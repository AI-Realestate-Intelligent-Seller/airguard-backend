const { AsyncLocalStorage } = require('async_hooks');

/**
 * Per-request scope available anywhere down the call chain without threading `req` through
 * services. Used by the cache logger to say which API a hit/miss belongs to.
 */
const storage = new AsyncLocalStorage();

/** Express middleware: opens the scope for the rest of the request. */
const middleware = (req, res, next) => {
  storage.run({ method: req.method, url: req.originalUrl }, next);
};

/** "GET /api/v1/articles/stats", or null outside a request (scripts, jobs). */
const currentRoute = () => {
  const scope = storage.getStore();
  return scope ? `${scope.method} ${scope.url}` : null;
};

module.exports = { middleware, currentRoute };
