const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const { authenticator } = require('otplib');
const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const { tokenTypes } = require('../config/tokens');
const { activityActions, entityTypes } = require('../config/activity');
const { User, VerificationCode } = require('../models');
const ApiError = require('../utils/ApiError');
const { encrypt, decrypt } = require('../utils/secretBox');
const activityService = require('./activity.service');
const emailService = require('./email.service');

/**
 * Two-factor authentication.
 * Methods: 'totp' (authenticator app) and 'email' (6-digit code by email).
 * When both are on, the authenticator app is used first at sign-in.
 */
authenticator.options = { step: 30, window: 1 }; // accept the previous/next 30s code for clock drift

const ISSUER = 'AirGuard CRM';
const CODE_TTL_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_SECONDS = 30;
const CHALLENGE_MINUTES = 10;
const METHOD_LABELS = { totp: 'authenticator app', email: 'email code' };

const selfEntity = (user) => ({ type: entityTypes.USER, id: user.id, label: user.fullName });

/** Enabled methods in priority order (authenticator app first). */
const enabledMethods = (user) => [user.totpEnabled && 'totp', user.emailTwoFactorEnabled && 'email'].filter(Boolean);

const status = (user) => ({
  totp: !!user.totpEnabled,
  email: !!user.emailTwoFactorEnabled,
  primary: enabledMethods(user)[0] || null,
});

/** "s****@airguard.com" */
const maskEmail = (email) =>
  email.replace(/^(.)(.*)(@.*)$/, (_, a, mid, domain) => `${a}${'*'.repeat(Math.min(Math.max(mid.length, 1), 6))}${domain}`);

/* ----------------------------------------------------------------------------
 * Email codes
 * ------------------------------------------------------------------------- */

const hashCode = (code) => crypto.createHash('sha256').update(`${config.jwt.secret}:${code}`).digest('hex');

/** Create and email a 6-digit code. purpose: 'login' | 'enable_email' | 'reset_password'. Throttled per user + purpose. */
const sendEmailCode = async (user, purpose) => {
  const last = await VerificationCode.findOne({ where: { userId: user.id, purpose }, order: [['createdAt', 'DESC']] });
  if (last && Date.now() - new Date(last.createdAt).getTime() < RESEND_COOLDOWN_SECONDS * 1000) {
    throw new ApiError(
      httpStatus.TOO_MANY_REQUESTS,
      `Please wait ${RESEND_COOLDOWN_SECONDS} seconds before requesting another code`
    );
  }
  // only the newest code is valid
  await VerificationCode.update({ consumedAt: new Date() }, { where: { userId: user.id, purpose, consumedAt: null } });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await VerificationCode.create({
    userId: user.id,
    purpose,
    codeHash: hashCode(code),
    expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60000),
  });
  const sent = await emailService.send('verificationCode', user.email, { user, code, purpose, minutes: CODE_TTL_MINUTES });
  if (!sent) throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, "We couldn't send the email. Please try again in a moment.");
  return { sentTo: maskEmail(user.email), expiresInMinutes: CODE_TTL_MINUTES, resendAfterSeconds: RESEND_COOLDOWN_SECONDS };
};

const verifyEmailCode = async (user, purpose, code) => {
  const record = await VerificationCode.findOne({
    where: { userId: user.id, purpose, consumedAt: null, expiresAt: { [Op.gt]: new Date() } },
    order: [['createdAt', 'DESC']],
  });
  if (!record || record.attempts >= CODE_MAX_ATTEMPTS) return false;
  const ok = crypto.timingSafeEqual(Buffer.from(record.codeHash), Buffer.from(hashCode(code)));
  if (ok) await record.update({ consumedAt: new Date() });
  else await record.increment('attempts');
  return ok;
};

/* ----------------------------------------------------------------------------
 * Authenticator app (TOTP)
 * ------------------------------------------------------------------------- */

/** Accept a code once: remember the 30s time-step it belongs to and reject replays. */
const verifyTotp = async (user, code) => {
  if (!user.totpSecret) return false;
  const delta = authenticator.checkDelta(code, decrypt(user.totpSecret));
  if (delta === null) return false;
  const step = Math.floor(Date.now() / 30000) + delta;
  if (user.totpLastStep && Number(user.totpLastStep) >= step) return false;
  await User.update({ totpLastStep: step }, { where: { id: user.id }, hooks: false, silent: true });
  // eslint-disable-next-line no-param-reassign
  user.totpLastStep = step;
  return true;
};

/** Step 1: new secret (kept as pending until confirmed) + QR code for the app. */
const startTotpSetup = async (user) => {
  if (user.totpEnabled) throw new ApiError(httpStatus.BAD_REQUEST, 'The authenticator app is already set up');
  const secret = authenticator.generateSecret(20);
  await User.update({ totpPendingSecret: encrypt(secret) }, { where: { id: user.id }, hooks: false });
  const otpauthUrl = authenticator.keyuri(user.email, ISSUER, secret);
  const qrCode = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240, color: { dark: '#172236', light: '#ffffff' } });
  return { secret, otpauthUrl, qrCode };
};

/** Step 2: the first code from the app proves it was scanned correctly. */
const confirmTotp = async (user, code, ctx = {}) => {
  const fresh = await User.findByPk(user.id);
  if (!fresh.totpPendingSecret) throw new ApiError(httpStatus.BAD_REQUEST, 'Start the setup again to get a new QR code');
  const secret = decrypt(fresh.totpPendingSecret);
  const delta = authenticator.checkDelta(code, secret);
  if (delta === null)
    throw new ApiError(httpStatus.BAD_REQUEST, "That code didn't match. Check the time on your phone and try again.");
  await User.update(
    {
      totpSecret: fresh.totpPendingSecret,
      totpPendingSecret: null,
      totpEnabled: true,
      totpLastStep: Math.floor(Date.now() / 30000) + delta,
    },
    { where: { id: user.id }, hooks: false }
  );
  await activityService.log(ctx, {
    actor: user,
    action: activityActions.AUTH_2FA_ENABLED,
    description: 'turned on two-factor sign-in with an authenticator app',
    entity: selfEntity(user),
    metadata: { method: 'totp' },
  });
};

/* ----------------------------------------------------------------------------
 * Email method
 * ------------------------------------------------------------------------- */

const confirmEmailMethod = async (user, code, ctx = {}) => {
  if (!(await verifyEmailCode(user, 'enable_email', code)))
    throw new ApiError(httpStatus.BAD_REQUEST, 'That code is invalid or has expired');
  await User.update({ emailTwoFactorEnabled: true }, { where: { id: user.id }, hooks: false });
  await activityService.log(ctx, {
    actor: user,
    action: activityActions.AUTH_2FA_ENABLED,
    description: 'turned on two-factor sign-in with email codes',
    entity: selfEntity(user),
    metadata: { method: 'email' },
  });
};

/** Turning a method off needs the current password. */
const disableMethod = async (user, method, password, ctx = {}) => {
  if (!(await user.isPasswordMatch(password))) throw new ApiError(httpStatus.BAD_REQUEST, 'Current password is incorrect');
  const patch =
    method === 'totp'
      ? { totpEnabled: false, totpSecret: null, totpPendingSecret: null, totpLastStep: null }
      : { emailTwoFactorEnabled: false };
  await User.update(patch, { where: { id: user.id }, hooks: false });
  await activityService.log(ctx, {
    actor: user,
    action: activityActions.AUTH_2FA_DISABLED,
    description: `turned off two-factor sign-in with ${method === 'totp' ? 'an authenticator app' : 'email codes'}`,
    entity: selfEntity(user),
    metadata: { method },
  });
};

/** Admin recovery when someone loses their phone: turns every method off. */
const resetForUser = async (target, ctx = {}) => {
  await User.update(
    { totpEnabled: false, totpSecret: null, totpPendingSecret: null, totpLastStep: null, emailTwoFactorEnabled: false },
    { where: { id: target.id }, hooks: false }
  );
  await activityService.log(ctx, {
    action: activityActions.USER_2FA_RESET,
    description: `turned off two-factor sign-in for ${target.fullName}`,
    entity: selfEntity(target),
  });
};

/* ----------------------------------------------------------------------------
 * Sign-in challenge
 * ------------------------------------------------------------------------- */

const createChallenge = (user) =>
  jwt.sign({ sub: user.id, type: tokenTypes.TWO_FACTOR, jti: crypto.randomUUID() }, config.jwt.secret, {
    expiresIn: `${CHALLENGE_MINUTES}m`,
  });

/** Challenge token → active user, or 401. */
const readChallenge = async (challengeToken) => {
  let payload;
  try {
    payload = jwt.verify(challengeToken, config.jwt.secret);
  } catch (e) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Your sign-in session expired. Please sign in again.');
  }
  if (payload.type !== tokenTypes.TWO_FACTOR) throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid sign-in session');
  const user = await User.findByPk(payload.sub);
  if (!user || !user.isActive) throw new ApiError(httpStatus.UNAUTHORIZED, 'Please sign in again');
  return user;
};

/** Check a sign-in code with the given method. */
const verifyLoginCode = async (user, method, code) => {
  if (!enabledMethods(user).includes(method))
    throw new ApiError(httpStatus.BAD_REQUEST, `Sign-in with ${METHOD_LABELS[method] || method} isn't turned on`);
  return method === 'totp' ? verifyTotp(user, code) : verifyEmailCode(user, 'login', code);
};

module.exports = {
  CODE_TTL_MINUTES,
  RESEND_COOLDOWN_SECONDS,
  verifyEmailCode,
  enabledMethods,
  status,
  maskEmail,
  sendEmailCode,
  startTotpSetup,
  confirmTotp,
  confirmEmailMethod,
  disableMethod,
  resetForUser,
  createChallenge,
  readChallenge,
  verifyLoginCode,
  METHOD_LABELS,
};
