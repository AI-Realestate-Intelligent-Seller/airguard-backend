const jwt = require('jsonwebtoken');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const logger = require('../config/logger');
const { tokenTypes } = require('../config/tokens');
const { hasPermission } = require('../config/permissions');
const ApiError = require('../utils/ApiError');
const { User } = require('../models');
const { roleInclude } = require('../services/user.service');

const ACTIVITY_THROTTLE_MS = 60 * 1000;

/** Record "last seen" at most once a minute per user, without touching updated_at. */
const touchLastActive = (user) => {
  const last = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
  if (Date.now() - last < ACTIVITY_THROTTLE_MS) return;
  User.update({ lastActiveAt: new Date() }, { where: { id: user.id }, silent: true, hooks: false }).catch((err) =>
    logger.warn(`lastActiveAt update failed: ${err.message}`)
  );
};

/**
 * Authenticate with a Bearer access token and optionally require permissions
 * (ALL of them). Permissions come from the user's role — see config/permissions.js.
 *
 *   router.get('/', auth(), …)                          // any signed-in user
 *   router.post('/', auth('users:create'), …)
 */
const auth =
  (...requiredPermissions) =>
  async (req, res, next) => {
    try {
      const [scheme, token] = (req.headers.authorization || '').split(' ');
      if (scheme !== 'Bearer' || !token) {
        throw new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate');
      }

      let payload;
      try {
        payload = jwt.verify(token, config.jwt.secret);
      } catch (e) {
        throw new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate');
      }
      if (payload.type !== tokenTypes.ACCESS) {
        throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token type');
      }

      const user = await User.findByPk(payload.sub, { include: [roleInclude] });
      if (!user || !user.isActive) {
        throw new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate');
      }

      if (!requiredPermissions.every((p) => hasPermission(user.permissions, p))) {
        throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to do that");
      }

      req.user = user;
      touchLastActive(user);
      next();
    } catch (err) {
      next(err);
    }
  };

module.exports = auth;
