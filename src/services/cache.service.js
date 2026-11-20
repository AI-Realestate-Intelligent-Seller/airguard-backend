const Redis = require('ioredis');
const config = require('../config/config');
const logger = require('../config/logger');
const { currentRoute } = require('../utils/requestScope');

/**
 * Read-through cache for expensive reads (the stats fan-outs, reference data, the public feed).
 *
 * Rules this follows, in order of importance:
 *  1. A cache must never break the app. Every Redis call is wrapped; on any failure we log
 *     once and fall through to the database. An unreachable Redis degrades to "no cache".
 *  2. REDIS_URL empty = disabled. Tests and fresh clones need no Redis.
 *  3. Entries are invalidated by tag, not by scanning keys. `getOrSet` records each key in a
 *     Redis set per tag; `invalidate` reads those sets and deletes the keys. SCAN/KEYS over a
 *     shared Upstash database would be slow and billed per key examined.
 *
 * Keys are `<prefix>:<key>` and tag sets `<prefix>:tag:<tag>`, so one Redis can serve several
 * environments (CACHE_PREFIX) without collisions.
 */
const enabled = () => !!config.cache.url;

let client = null;
let warned = false;

/** Lazily built; one connection per process, reused. */
const redis = () => {
  if (!client) {
    client = new Redis(config.cache.url, {
      lazyConnect: true,
      // a cache is optional: fail fast and fall back rather than queue requests behind retries
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 5000,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });
    // without a listener, a connection error would be an unhandled 'error' event and crash the process
    client.on('error', (err) => {
      if (!warned) {
        logger.warn(`Cache unavailable, serving from the database: ${err.message}`);
        warned = true;
      }
    });
    client.on('ready', () => {
      warned = false;
      logger.info('Cache connected');
    });
    client.connect().catch(() => {}); // the 'error' handler above reports it
  }
  return client;
};

/**
 * The client, but only when it can actually take a command. Returns null while the socket is
 * connecting or down — callers then skip the cache instead of waiting on it, so a dead Redis
 * adds no latency. `enableOfflineQueue: false` means an unguarded command would just throw.
 */
const live = () => {
  if (!enabled()) return null;
  const c = redis();
  return c.status === 'ready' ? c : null;
};

/** Wait for the connection to come up (scripts and tests; request paths use `live()`). */
const ready = async (timeoutMs = 5000) => {
  if (!enabled()) return false;
  const c = redis();
  if (c.status === 'ready') return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    c.once('ready', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
};

const namespaced = (key) => `${config.cache.prefix}:${key}`;
const tagKey = (tag) => `${config.cache.prefix}:tag:${tag}`;

/**
 * Cached value for `key`, else `produce()`'s result — stored under every tag in `tags`.
 * `ttl` defaults to CACHE_TTL_SECONDS. Tag sets outlive their entries so a late
 * invalidation still finds the key.
 */
const getOrSet = async (key, { ttl = config.cache.ttl, tags = [] } = {}, produce) => {
  const route = currentRoute();
  const where = route ? `${route} [${key}]` : `[${key}]`;

  const c = live();
  if (!c) {
    if (enabled()) logger.info(`[cache] BYPASS  ${where} → Redis not ready, fetched from DB`);
    return produce();
  }

  try {
    const started = Date.now();
    const hit = await c.get(namespaced(key));
    if (hit !== null) {
      logger.info(`[cache] HIT     ${where} → served from Redis (${Date.now() - started}ms)`);
      return JSON.parse(hit);
    }
  } catch (err) {
    logger.debug(`Cache read failed for ${key}: ${err.message}`);
  }

  const started = Date.now();
  const value = await produce();
  logger.info(`[cache] MISS    ${where} → fetched from DB (${Date.now() - started}ms), caching for ${ttl}s`);

  try {
    const pipe = c.pipeline();
    pipe.set(namespaced(key), JSON.stringify(value), 'EX', ttl);
    tags.forEach((tag) => {
      pipe.sadd(tagKey(tag), namespaced(key));
      pipe.expire(tagKey(tag), ttl * 10);
    });
    await pipe.exec();
  } catch (err) {
    logger.debug(`Cache write failed for ${key}: ${err.message}`);
  }

  return value;
};

/** Drop everything filed under these tags. Called after any write that changes what they hold. */
const invalidate = async (...tags) => {
  const list = tags.flat().filter(Boolean);
  const c = live();
  if (!c || !list.length) return;
  try {
    const keySets = await Promise.all(list.map((tag) => c.smembers(tagKey(tag))));
    const keys = [...new Set(keySets.flat())];
    const pipe = c.pipeline();
    if (keys.length) pipe.del(...keys);
    list.forEach((tag) => pipe.del(tagKey(tag)));
    await pipe.exec();
    logger.info(`[cache] CLEAR   tags=${list.join(',')} → ${keys.length} key(s) removed`);
  } catch (err) {
    logger.debug(`Cache invalidation failed for ${list.join(', ')}: ${err.message}`);
  }
};

/** Everything this app owns, by prefix. For a deploy hook or a manual reset — not per-request. */
const flush = async () => {
  const c = live();
  if (!c) return 0;
  try {
    const keys = await c.keys(`${config.cache.prefix}:*`);
    if (keys.length) await c.del(...keys);
    return keys.length;
  } catch (err) {
    logger.warn(`Cache flush failed: ${err.message}`);
    return 0;
  }
};

const close = async () => {
  if (!client) return;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
  client = null;
};

/**
 * Wraps a read so its result is cached. `keyFn` turns the arguments into a key — it must
 * include everything the result depends on, the actor especially: stats carry per-user
 * counts like "assigned to me", so a key that ignored the actor would serve one user's
 * numbers to another.
 */
const cached =
  (keyFn, options, fn) =>
  (...args) =>
    getOrSet(keyFn(...args), options, () => fn(...args));

/**
 * Wraps a map of write functions so each drops `tags` once it succeeds. A throwing write
 * leaves the cache alone, which is right: nothing changed. Invalidation failures are
 * swallowed by `invalidate`, so a cache outage can't fail a write — the cost is entries
 * living out their TTL, which is why TTLs stay short.
 */
const invalidating = (tags, fns) =>
  Object.fromEntries(
    Object.entries(fns).map(([name, fn]) => [
      name,
      async (...args) => {
        const result = await fn(...args);
        await invalidate(tags);
        return result;
      },
    ])
  );

module.exports = { enabled, ready, getOrSet, invalidate, cached, invalidating, flush, close, redis };
