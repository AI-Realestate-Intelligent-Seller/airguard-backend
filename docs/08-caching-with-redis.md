# Backend — Caching with Redis

The read-through cache that sits in front of the expensive reads, how it is invalidated, and how to run and inspect it
Document version: 12 November 2026

---

## 1. Why there is a cache

Several CRM screens open with a row of stat tiles. Each tile set is several aggregate queries: the order stats are 8 queries including revenue, inquiry stats are 7, ticket stats are 6 plus a response-time average. The public website also reads the same article feed, book catalogue and contact-form topic list on every page view. These reads are expensive and their results change only when someone writes. A short-lived cache in Redis saves the database that work.

The cache is **optional**. With no Redis configured the API behaves exactly as before, which is how the test suite and a fresh clone run.

---

## 2. Design rules

These rules are in `src/services/cache.service.js`, in order of importance.

1. **The cache can never break the app.** Every Redis call is wrapped. On any failure the service logs once and falls through to the database. An unreachable Redis just means no caching.
2. **A dead Redis adds no latency.** The client is created with `enableOfflineQueue: false` and `maxRetriesPerRequest: 1`. A request only uses Redis when the connection is already `ready`. Otherwise it goes straight to the database instead of waiting.
3. **Empty `REDIS_URL` = disabled.** Nothing tries to connect.
4. **Invalidation by tag, not by key scan.** When an entry is written it is also added to a Redis set for each of its tags. A write later deletes everything in those sets. `KEYS`/`SCAN` is never used on a request path, because on a shared Upstash database it is slow and billed per key examined.
5. **Short TTLs.** If invalidation fails (for example Redis drops during a write), the worst case is an entry living out its TTL. That is why the default is 60 seconds.
6. **Keys include everything the result depends on.** Stats that contain per-user counts such as "assigned to me" are keyed by the actor's id. One user must never be served another user's numbers.

Keys are stored as `<CACHE_PREFIX>:<key>` and tag sets as `<CACHE_PREFIX>:tag:<tag>`, so one Redis can serve several environments (dev, staging, production) without collisions.

---

## 3. The API

| Function | Use |
|---|---|
| `cached(keyFn, { ttl, tags }, fn)` | wraps a read; `keyFn(...args)` builds the key from the same arguments |
| `invalidating(tags, { write1, write2, … })` | wraps write functions so each drops `tags` after it succeeds; a write that throws leaves the cache alone |
| `getOrSet(key, { ttl, tags }, produce)` | the primitive the two above are built on |
| `invalidate(...tags)` | drop everything filed under the tags |
| `flush()` | drop every key under the prefix — for a deploy hook or manual reset, never per request |
| `enabled()`, `ready()`, `close()` | state, wait-for-connection (scripts/tests), graceful shutdown |

A service exposes the cached version under the original name and keeps the uncached implementation as `compute…`:

```js
const getOrderStats = cache.cached(
  (actor) => `order:stats:${actor?.id || 'anon'}`,
  { tags: ['orders'] },
  computeOrderStats
);

module.exports = {
  getOrderStats,
  ...cache.invalidating(['orders'], { createOrder, updateOrder, /* every write */ }),
};
```

Controllers do not change. They call the same service function names as before.

---

## 4. What is cached

| Service | Key | Tag | TTL | Notes |
|---|---|---|---|---|
| Orders | `order:stats:<actor>` | `orders` | default | per actor |
| Inquiries | `inquiry:stats:<inbox or all>:<actor>` | `inquiries` | default | per inbox and per actor |
| Demo bookings | `booking:stats:<actor>` | `bookings` | default | per actor |
| Support | `ticket:stats:<actor>` | `tickets` | default | per actor |
| Newsletter | `newsletter:stats:<days>` | `newsletter` | default | keyed by the window requested |
| Users | `user:stats` | `users` | default | same for everyone |
| Articles | `article:stats`, `article:tags`, `article:published:<category>:<tag>:<search>:<page>:<limit>` | `articles` | default | the public feed is keyed by every filter |
| Books | `book:stats`, `book:published` | `books` | default | stats and the public catalogue |
| Inquiry inboxes | `inbox:public` | `inboxes` | 600 s | the contact form's topic list (reference data) |

Every write in those services is wrapped with `invalidating`, so for example creating, updating, assigning or deleting an inquiry, receiving an inbound email or adding a message all drop the `inquiries` tag.

**Adding caching to another read:** rename the function to `compute…`, wrap it with `cache.cached`, choose a key that includes every argument the result depends on (including the actor when there are per-user numbers), pick a tag, then wrap *every* write that can change the result with `cache.invalidating` for that tag. If one write is missed, people see stale data until the TTL runs out.

---

## 5. Logging

Every cache decision is logged at `info` with the API route that triggered it. The route comes from a per-request scope (`src/utils/requestScope.js`, built on `AsyncLocalStorage`, registered first in `app.js`), so services do not need `req` passed in.

```
[cache] MISS    GET /api/v1/orders/stats [order:stats:…] → fetched from DB (84ms), caching for 60s
[cache] HIT     GET /api/v1/orders/stats [order:stats:…] → served from Redis (3ms)
[cache] BYPASS  GET /api/v1/orders/stats [order:stats:…] → Redis not ready, fetched from DB
[cache] CLEAR   tags=orders → 3 key(s) removed
```

Connection problems are logged once as a warning ("Cache unavailable, serving from the database"), and "Cache connected" is logged when it comes back.

---

## 6. Configuration

| Variable | Purpose |
|---|---|
| `REDIS_URL` | Redis connection URL. Empty turns caching off. Upstash is TLS-only, so its URL must use the `rediss://` scheme. Use the Node/ioredis connection string, not the REST URL/token |
| `CACHE_TTL_SECONDS` | default lifetime of an entry (seconds) |
| `CACHE_PREFIX` | key prefix, so one Redis can serve several environments |

Values live only in `.env` and in the host's environment settings. Put the Redis instance in the same region as the API. Otherwise a cache hit can take longer than the query it replaces.

The health endpoint (`GET /api/v1/health`) now reports `cache: up | off | <connection status>`. The cache is informational only: a down cache never turns health into `degraded`. Only the database does that. On shutdown the Redis connection is closed before the database.

---

## 7. Inspecting the cache

```bash
npm run cache:status              # connected? and what is cached right now (keys, TTLs, tags)
npm run cache:status -- --bench   # cold vs warm timing for the cached reads, and DB queries saved
npm run cache:status -- --flush   # drop everything under CACHE_PREFIX
```

---

## 8. Tests

`tests/unit/cache.test.js` covers five cases. With caching disabled, reads go straight to the source and invalidate/flush are no-ops. `cached()` keys on its arguments, so one actor never sees another's numbers. `invalidating()` returns the write's result and leaves the cache alone when the write throws. An unreachable Redis degrades to no cache instead of failing the request. The test environment sets `REDIS_URL` empty, so the integration suite always exercises the database path.
