const express = require('express');
const { sequelize } = require('../../models');
const cache = require('../../services/cache.service');

const router = express.Router();

router.get('/', async (req, res) => {
  let database = 'up';
  try {
    await sequelize.authenticate();
  } catch (e) {
    database = 'down';
  }
  // the cache is optional: report it, but never let it change the health verdict
  let cacheState = 'off';
  if (cache.enabled()) cacheState = cache.redis().status === 'ready' ? 'up' : cache.redis().status;

  res.status(database === 'up' ? 200 : 503).send({
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    cache: cacheState,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
