const { status: httpStatus } = require('http-status');
const { Token, User } = require('../models');
const { tokenTypes } = require('../config/tokens');
const { activityActions, entityTypes } = require('../config/activity');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');
const tokenService = require('./token.service');
const emailService = require('./email.service');
const userService = require('./user.service');
const activityService = require('./activity.service');
const mediaService = require('./media.service');
const twoFactorService = require('./twoFactor.service');

const selfEntity = (user) => ({ type: entityTypes.USER, id: user.id, label: user.fullName });

const loginUserWithEmailAndPassword = async (email, password, ctx = {}) => {
  const user = await userService.getUserByEmail(email);
  if (!user || !(await user.isPasswordMatch(password))) {
    if (user) {
      await activityService.log(ctx, {
        actor: user,
        action: activityActions.AUTH_LOGIN_FAILED,
        description: 'failed to sign in (wrong password)',
        entity: selfEntity(user),
      });
    }
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Incorrect email or password');
  }
  if (!user.isActive) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Your account has been deactivated. Contact an administrator.');
  }
  return user;
};

/**
 * Password OK. With 2FA on, the caller gets a challenge instead of tokens;
 * `completeSignIn` runs after the code is verified.
 */
const completeSignIn = async (user, ctx = {}, method = null) => {
  user.lastLoginAt = new Date();
  user.lastActiveAt = user.lastLoginAt;
  await user.save();
  await activityService.log(ctx, {
    actor: user,
    action: activityActions.AUTH_LOGIN,
    description: method ? `signed in (verified with ${twoFactorService.METHOD_LABELS[method]})` : 'signed in',
    entity: selfEntity(user),
    ...(method && { metadata: { twoFactor: method } }),
  });
  return user;
};

/** Second step of sign-in: verify the code for the challenge; returns the user with role. */
const verifyTwoFactorLogin = async (challengeToken, method, code, ctx = {}) => {
  const user = await twoFactorService.readChallenge(challengeToken);
  if (!(await twoFactorService.verifyLoginCode(user, method, code))) {
    await activityService.log(ctx, {
      actor: user,
      action: activityActions.AUTH_LOGIN_FAILED,
      description: `failed to sign in (wrong ${twoFactorService.METHOD_LABELS[method]} code)`,
      entity: selfEntity(user),
    });
    throw new ApiError(
      httpStatus.UNAUTHORIZED,
      method === 'totp'
        ? "That code didn't work. Enter the current code from your app."
        : 'That code is invalid or has expired'
    );
  }
  return completeSignIn(await userService.getUserById(user.id), ctx, method);
};

const logout = async (refreshToken, ctx = {}) => {
  const tokenDoc = await Token.findOne({ where: { token: refreshToken, type: tokenTypes.REFRESH, blacklisted: false } });
  if (!tokenDoc) throw new ApiError(httpStatus.NOT_FOUND, 'Not found');
  await tokenDoc.destroy();
  const user = await userService.getUserById(tokenDoc.userId);
  if (user) {
    await activityService.log(ctx, {
      actor: user,
      action: activityActions.AUTH_LOGOUT,
      description: 'signed out',
      entity: selfEntity(user),
    });
  }
};

/** Rotate the refresh token: the old one is consumed, a new pair is issued. */
const refreshAuth = async (refreshToken) => {
  const tokenDoc = await tokenService.verifyToken(refreshToken, tokenTypes.REFRESH);
  const user = await userService.getUserById(tokenDoc.userId);
  if (!user || !user.isActive) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate');
  }
  await tokenDoc.destroy();
  const tokens = await tokenService.generateAuthTokens(user);
  return { user, tokens };
};

/** Self-service profile edit (audited by userService as "updated the profile of …"). */
const updateProfile = (user, body, ctx = {}) => userService.updateUserById(user.id, body, { ...ctx, actor: user });

/**
 * Replace (file) or remove (null) the signed-in user's profile picture.
 * The previous image is deleted. Returns the reloaded user (with role).
 */
const setAvatar = async (user, file, ctx = {}) => {
  const media = file ? await mediaService.uploadImage(file, { ...ctx, actor: user }) : null;
  const previous = user.avatarId;
  await User.update({ avatarId: media?.id ?? null }, { where: { id: user.id } });
  if (previous && previous !== media?.id) await mediaService.deleteMedia(previous);
  await activityService.log(ctx, {
    action: activityActions.USER_UPDATED,
    actor: user,
    description: media ? 'updated their profile picture' : 'removed their profile picture',
    entity: selfEntity(user),
  });
  return userService.getUserById(user.id);
};

const SAME_PASSWORD_MESSAGE = 'Your new password must be different from your current password';

const changePassword = async (user, currentPassword, newPassword, ctx = {}) => {
  if (!(await user.isPasswordMatch(currentPassword))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Current password is incorrect');
  }
  if (await user.isPasswordMatch(newPassword)) throw new ApiError(httpStatus.BAD_REQUEST, SAME_PASSWORD_MESSAGE);
  user.password = newPassword; // hashed by the model hook
  await user.save();
  await Token.destroy({ where: { userId: user.id, type: tokenTypes.REFRESH } });
  await activityService.log(ctx, {
    action: activityActions.AUTH_PASSWORD_CHANGED,
    description: 'changed their password',
    entity: selfEntity(user),
  });
};

/* ----------------------------------------------------------------------------
 * Forgot password: email code → short-lived reset token → new password
 * ------------------------------------------------------------------------- */

const RESET_PURPOSE = 'reset_password';
const INVALID_CODE = 'That code is invalid or has expired';
const RESET_EXPIRED = 'Your reset session expired. Request a new code to try again.';

/**
 * Step 1. Emails a 6-digit code to an active account. The answer is the same whether the
 * account exists or not, so this form can't be used to find out who works here.
 */
const requestPasswordReset = async (email) => {
  const user = await userService.getUserByEmail(email);
  if (user && user.isActive) {
    try {
      await twoFactorService.sendEmailCode(user, RESET_PURPOSE);
    } catch (err) {
      // resend cooldown or a mail outage: keep the response identical
      if (err.statusCode !== httpStatus.TOO_MANY_REQUESTS)
        logger.warn(`password reset code for ${email} not sent: ${err.message}`);
    }
  }
  return {
    expiresInMinutes: twoFactorService.CODE_TTL_MINUTES,
    resendAfterSeconds: twoFactorService.RESEND_COOLDOWN_SECONDS,
  };
};

/** Step 2. A correct code is exchanged for a single-use reset token (the code is consumed). */
const verifyPasswordResetCode = async (email, code) => {
  const user = await userService.getUserByEmail(email);
  if (!user || !user.isActive || !(await twoFactorService.verifyEmailCode(user, RESET_PURPOSE, code))) {
    throw new ApiError(httpStatus.BAD_REQUEST, INVALID_CODE);
  }
  const minutes = config.jwt.resetPasswordExpirationMinutes;
  const expires = new Date(Date.now() + minutes * 60000);
  const resetToken = tokenService.generateToken(user.id, expires, tokenTypes.RESET_PASSWORD);
  await Token.destroy({ where: { userId: user.id, type: tokenTypes.RESET_PASSWORD } });
  await tokenService.saveToken(resetToken, user.id, expires, tokenTypes.RESET_PASSWORD);
  return { resetToken, expiresInMinutes: minutes };
};

/** Step 3. Set the new password (must differ from the current one) and sign out everywhere. */
const resetPassword = async (resetToken, newPassword, ctx = {}) => {
  let tokenDoc;
  try {
    tokenDoc = await tokenService.verifyToken(resetToken, tokenTypes.RESET_PASSWORD);
  } catch (e) {
    throw new ApiError(httpStatus.UNAUTHORIZED, RESET_EXPIRED);
  }
  const user = await userService.getUserById(tokenDoc.userId);
  if (!user || !user.isActive) throw new ApiError(httpStatus.UNAUTHORIZED, RESET_EXPIRED);
  if (await user.isPasswordMatch(newPassword)) throw new ApiError(httpStatus.BAD_REQUEST, SAME_PASSWORD_MESSAGE);

  user.password = newPassword; // hashed by the model hook
  await user.save();
  await Token.destroy({ where: { userId: user.id, type: [tokenTypes.REFRESH, tokenTypes.RESET_PASSWORD] } });
  await activityService.log(ctx, {
    actor: user,
    action: activityActions.AUTH_PASSWORD_RESET,
    description: 'reset their password with an email code',
    entity: selfEntity(user),
  });
  await emailService.send('passwordChanged', user.email, { user, ip: ctx.ip });
};

module.exports = {
  requestPasswordReset,
  verifyPasswordResetCode,
  resetPassword,
  loginUserWithEmailAndPassword,
  completeSignIn,
  verifyTwoFactorLogin,
  logout,
  refreshAuth,
  updateProfile,
  setAvatar,
  changePassword,
};
