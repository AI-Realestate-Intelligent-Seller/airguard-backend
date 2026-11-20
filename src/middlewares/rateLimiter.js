const { rateLimit } = require('express-rate-limit');

/** Throttle repeated failed attempts on auth endpoints. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { code: 429, message: 'Too many requests, please try again later' },
});

/** Public website forms (demo request, support, newsletter): per IP. */
const publicFormLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { code: 429, message: 'Too many submissions, please try again in a few minutes' },
});

module.exports = { authLimiter, publicFormLimiter };
