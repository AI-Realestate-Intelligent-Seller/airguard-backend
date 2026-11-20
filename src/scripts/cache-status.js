/**
 * Inspect or exercise the Redis cache.
 *
 *   npm run cache:status           # is it connected, and what is cached right now
 *   npm run cache:status -- --bench  # cold vs warm timing + DB queries saved
 *   npm run cache:status -- --flush  # drop everything under CACHE_PREFIX
 */
const config = require('../config/config');
const cache = require('../services/cache.service');

const ms = (n) => `${n}ms`.padStart(8);

const status = async () => {
  const c = cache.redis();
  const keys = (await c.keys(`${config.cache.prefix}:*`)).sort();
  if (!keys.length) {
    console.log('\nNothing cached yet. Hit a /stats endpoint, then run this again.');
    console.log('(Entries live for CACHE_TTL_SECONDS =', config.cache.ttl, 'seconds, so they do expire.)');
    return;
  }

  const entries = [];
  const tags = [];
  for (const key of keys) {
    // eslint-disable-next-line no-await-in-loop
    const [type, ttl] = await Promise.all([c.type(key), c.ttl(key)]);
    const short = key.slice(config.cache.prefix.length + 1);
    if (type === 'set') {
      // eslint-disable-next-line no-await-in-loop
      tags.push({ name: short, members: await c.scard(key), ttl });
    } else {
      // eslint-disable-next-line no-await-in-loop
      const bytes = await c.strlen(key);
      entries.push({ name: short, bytes, ttl });
    }
  }

  console.log(`\nCACHED ENTRIES (${entries.length})`);
  entries.forEach((e) => console.log(`  ${e.name.padEnd(56)} ${String(e.bytes).padStart(6)} bytes   expires in ${e.ttl}s`));
  console.log(`\nTAG SETS (${tags.length}) — what a write will invalidate`);
  tags.forEach((t) => console.log(`  ${t.name.padEnd(56)} ${String(t.members).padStart(6)} entries  expires in ${t.ttl}s`));
};

/** Same read twice: the second should do no database work. */
const bench = async () => {
  const { sequelize } = require('../models');
  const services = require('../services');
  const cases = [
    ['inquiry stats', () => services.inquiryService.getInquiryStats(null, null), 'inquiries'],
    ['order stats', () => services.orderService.getOrderStats(null), 'orders'],
    ['booking stats', () => services.bookingService.getBookingStats(null), 'bookings'],
    ['ticket stats', () => services.supportService.getTicketStats(null), 'tickets'],
    ['user stats', () => services.userService.getUserStats(), 'users'],
    ['article stats', () => services.articleService.getArticleStats(), 'articles'],
    ['book stats', () => services.bookService.getBookStats(), 'books'],
    ['newsletter stats', () => services.newsletterService.getStats(30), 'newsletter'],
  ];

  let queries = 0;
  sequelize.options.logging = () => {
    queries += 1;
  };

  console.log(
    `\n${''.padEnd(20)}${'COLD'.padStart(8)} ${'queries'.padStart(8)}${'WARM'.padStart(10)} ${'queries'.padStart(8)}`
  );
  for (const [label, run, tag] of cases) {
    // eslint-disable-next-line no-await-in-loop
    await cache.invalidate(tag); // start from a guaranteed miss
    queries = 0;
    let t = Date.now();
    // eslint-disable-next-line no-await-in-loop
    await run();
    const cold = Date.now() - t;
    const coldQ = queries;

    queries = 0;
    t = Date.now();
    // eslint-disable-next-line no-await-in-loop
    await run();
    const warm = Date.now() - t;
    console.log(`${label.padEnd(20)}${ms(cold)} ${String(coldQ).padStart(8)}${ms(warm)} ${String(queries).padStart(8)}`);
  }
  console.log('\nwarm "queries" should be 0 — that column is the database work the cache removed.');
  await sequelize.close();
};

const run = async () => {
  console.log(
    `cache: ${cache.enabled() ? 'enabled' : 'DISABLED (REDIS_URL is empty)'}   prefix: ${config.cache.prefix}   ttl: ${config.cache.ttl}s`
  );
  if (!cache.enabled()) return;

  const connected = await cache.ready(15000);
  console.log(`connection: ${connected ? 'ready' : 'NOT CONNECTED — check REDIS_URL (Upstash needs rediss://)'}`);
  if (!connected) return;

  if (process.argv.includes('--flush')) {
    console.log(`\nflushed ${await cache.flush()} keys`);
    return;
  }
  if (process.argv.includes('--bench')) {
    await bench();
    return;
  }
  await status();
};

run()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cache.close();
    process.exit(process.exitCode || 0);
  });
