const { EventEmitter } = require('events');
const crypto = require('crypto');
const Redis = require('ioredis');
const config = require('../config/config');
const logger = require('../config/logger');

/**
 * Pushes events to people who have the CRM open (the notifications stream).
 *
 * In one process an EventEmitter is enough. With several (Vercel functions, several servers),
 * an event raised in one has to reach a stream held open by another: when REDIS_URL is set,
 * each event is also published on Redis and every process relays what it hears to its own
 * streams. Without Redis it degrades to same-process delivery, and the CRM still catches up
 * each time its stream reconnects (it asks for what it missed).
 */

const ORIGIN = crypto.randomUUID(); // this process; skip our own echoes from Redis
const local = new EventEmitter();
local.setMaxListeners(0);

const channel = () => `${config.cache.prefix}:realtime`;
let publisher = null;
let subscriber = null;
let warned = false;
let publisherDown = false; // known unreachable: don't make anyone wait for it

const connection = (role) => {
  const c = new Redis(config.cache.url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: role === 'subscriber', // the subscriber may queue its SUBSCRIBE until connected
    connectTimeout: 5000,
    retryStrategy: (times) => Math.min(times * 1000, 10000),
  });
  c.on('error', (err) => {
    if (role === 'publisher') publisherDown = true;
    if (!warned) {
      logger.warn(`Realtime relay unavailable (${role}); same-process delivery only: ${err.message}`);
      warned = true;
    }
  });
  c.on('ready', () => {
    if (role === 'publisher') publisherDown = false;
  });
  c.connect().catch(() => {});
  return c;
};

/** Listen on Redis once per process (on the first stream). */
const ensureSubscriber = () => {
  if (subscriber || !config.cache.url || config.env === 'test') return;
  subscriber = connection('subscriber');
  subscriber.subscribe(channel()).catch((err) => logger.warn(`Realtime relay: could not subscribe: ${err.message}`));
  subscriber.on('message', (_, raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.origin !== ORIGIN) local.emit(`user:${msg.userId}`, msg.event);
    } catch {
      // ignore malformed messages
    }
  });
};

/** Wait (briefly) for a connection to be usable; false when Redis isn't reachable. */
const whenReady = (c, ms = 3000) =>
  c.status === 'ready'
    ? Promise.resolve(true)
    : new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), ms);
        c.once('ready', () => {
          clearTimeout(timer);
          resolve(true);
        });
      });

/**
 * Send `event` ({ type, data }) to every open stream of `userId`, in this and other processes.
 * The first publish of a process opens the Redis connection and waits for it (a serverless
 * instance may only ever publish once), but never longer than a few seconds.
 */
const publish = async (userId, event) => {
  local.emit(`user:${userId}`, event);
  if (!config.cache.url || config.env === 'test') return;
  if (!publisher) publisher = connection('publisher');
  if (publisherDown || !(await whenReady(publisher))) return;
  await publisher.publish(channel(), JSON.stringify({ origin: ORIGIN, userId, event })).catch(() => {});
};

/** Receive events for `userId`; returns the function that stops listening. */
const subscribe = (userId, handler) => {
  ensureSubscriber();
  const key = `user:${userId}`;
  local.on(key, handler);
  return () => local.off(key, handler);
};

const close = async () => {
  await Promise.all([publisher, subscriber].filter(Boolean).map((c) => c.quit().catch(() => {})));
  publisher = null;
  subscriber = null;
};

module.exports = { publish, subscribe, close };
