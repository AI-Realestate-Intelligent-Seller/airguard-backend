const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const { tokenTypes } = require('../config/tokens');
const { Token } = require('../models');
const ApiError = require('../utils/ApiError');

const addMinutes = (minutes) => new Date(Date.now() + minutes * 60 * 1000);
const addDays = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

/**
 * Sign a JWT
 * @param {string} userId
 * @param {Date} expires
 * @param {string} type
 */
const generateToken = (userId, expires, type, secret = config.jwt.secret) =>
  jwt.sign(
    {
      sub: userId,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(expires.getTime() / 1000),
      type,
      jti: crypto.randomUUID(), // makes every token unique, even when issued in the same second
    },
    secret
  );

const saveToken = (token, userId, expires, type, blacklisted = false) =>
  Token.create({ token, userId, expires, type, blacklisted });

/**
 * Verify a stored token (refresh / reset) and return its DB row, or throw.
 */
const verifyToken = async (token, type) => {
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret);
  } catch (e) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid or expired token');
  }
  const tokenDoc = await Token.findOne({ where: { token, type, userId: payload.sub, blacklisted: false } });
  if (!tokenDoc) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid or expired token');
  }
  return tokenDoc;
};

/**
 * Issue an access + refresh token pair and persist the refresh token.
 * @param {User} user
 */
const generateAuthTokens = async (user) => {
  const accessTokenExpires = addMinutes(config.jwt.accessExpirationMinutes);
  const accessToken = generateToken(user.id, accessTokenExpires, tokenTypes.ACCESS);

  const refreshTokenExpires = addDays(config.jwt.refreshExpirationDays);
  const refreshToken = generateToken(user.id, refreshTokenExpires, tokenTypes.REFRESH);
  await saveToken(refreshToken, user.id, refreshTokenExpires, tokenTypes.REFRESH);

  return {
    access: { token: accessToken, expires: accessTokenExpires },
    refresh: { token: refreshToken, expires: refreshTokenExpires },
  };
};

module.exports = {
  generateToken,
  saveToken,
  verifyToken,
  generateAuthTokens,
};
