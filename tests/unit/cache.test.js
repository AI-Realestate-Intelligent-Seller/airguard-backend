const config = require('../../src/config/config');
const cache = require('../../src/services/cache.service');

/**
 * The suite runs with REDIS_URL empty (tests/setup/env.js), so these cover the disabled
 * path and the guarantees that hold regardless of Redis: reads still work, writes still
 * work, and nothing throws. The wiring against a live Redis is exercised separately.
 */
describe('cache service', () => {
  afterEach(() => {
    config.cache.url = '';
  });

  test('disabled: every read goes straight to the source', async () => {
    expect(cache.enabled()).toBe(false);
    let calls = 0;
    const produce = async () => {
      calls += 1;
      return { n: calls };
    };
    expect(await cache.getOrSet('k', { tags: ['t'] }, produce)).toEqual({ n: 1 });
    expect(await cache.getOrSet('k', { tags: ['t'] }, produce)).toEqual({ n: 2 });
    expect(calls).toBe(2);
  });

  test('disabled: invalidate and flush are no-ops rather than errors', async () => {
    await expect(cache.invalidate('anything')).resolves.toBeUndefined();
    await expect(cache.flush()).resolves.toBe(0);
    await expect(cache.ready()).resolves.toBe(false);
  });

  test("cached() keys on the arguments, so one actor never sees another actor's numbers", async () => {
    const seen = [];
    const fn = cache.cached(
      (inboxId, actor) => `stats:${inboxId}:${actor.id}`,
      {},
      async (inboxId, actor) => {
        seen.push(`${inboxId}/${actor.id}`);
        return { mine: actor.id };
      }
    );
    expect(await fn('inbox-1', { id: 'u1' })).toEqual({ mine: 'u1' });
    expect(await fn('inbox-1', { id: 'u2' })).toEqual({ mine: 'u2' });
    expect(seen).toEqual(['inbox-1/u1', 'inbox-1/u2']);
  });

  test('invalidating() returns the write result and leaves the cache alone when it throws', async () => {
    const wrapped = cache.invalidating(['things'], {
      ok: async (x) => `saved ${x}`,
      boom: async () => {
        throw new Error('constraint violation');
      },
    });
    expect(await wrapped.ok('a')).toBe('saved a');
    await expect(wrapped.boom()).rejects.toThrow('constraint violation');
  });

  test('an unreachable Redis degrades to no cache instead of failing the request', async () => {
    // a port nothing listens on: the client never reaches 'ready', so live() returns null
    config.cache.url = 'redis://127.0.0.1:6399';
    let calls = 0;
    const produce = async () => {
      calls += 1;
      return { ok: true };
    };
    expect(await cache.getOrSet('down:1', { tags: ['x'] }, produce)).toEqual({ ok: true });
    expect(await cache.getOrSet('down:1', { tags: ['x'] }, produce)).toEqual({ ok: true });
    expect(calls).toBe(2); // served from the source both times, no throw
    await expect(cache.invalidate('x')).resolves.toBeUndefined();
    await cache.close();
  });
});
