const { status: httpStatus } = require('http-status');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { authService, tokenService, twoFactorService } = require('../services');

/** The signed-in user as the CRM needs it: profile + role + flattened permissions. */
const serializeSession = (user) => ({ ...user.toJSON(), permissions: user.permissions });

const login = catchAsync(async (req, res) => {
  const { email, password } = req.body;
  const ctx = requestContext(req);
  const user = await authService.loginUserWithEmailAndPassword(email, password, ctx);
  const methods = twoFactorService.enabledMethods(user);
  if (methods.length) {
    // password is right; finish with the highest-priority method (authenticator app first)
    const method = methods[0];
    let email = null;
    if (method === 'email') email = await twoFactorService.sendEmailCode(user, 'login');
    return res.send({
      twoFactorRequired: true,
      challengeToken: twoFactorService.createChallenge(user),
      method,
      methods,
      emailHint: twoFactorService.maskEmail(user.email),
      ...(email && { email }),
    });
  }
  await authService.completeSignIn(user, ctx);
  const tokens = await tokenService.generateAuthTokens(user);
  return res.send({ user: serializeSession(user), tokens });
});

const logout = catchAsync(async (req, res) => {
  await authService.logout(req.body.refreshToken, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const refreshTokens = catchAsync(async (req, res) => {
  const { user, tokens } = await authService.refreshAuth(req.body.refreshToken);
  res.send({ user: serializeSession(user), tokens });
});

const getMe = catchAsync(async (req, res) => {
  res.send(serializeSession(req.user));
});

const updateMe = catchAsync(async (req, res) => {
  const user = await authService.updateProfile(req.user, req.body, requestContext(req));
  res.send(serializeSession(user));
});

const changePassword = catchAsync(async (req, res) => {
  await authService.changePassword(req.user, req.body.currentPassword, req.body.newPassword, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const uploadAvatar = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(httpStatus.BAD_REQUEST, 'Choose an image to upload');
  res.send(serializeSession(await authService.setAvatar(req.user, req.file, requestContext(req))));
});

const removeAvatar = catchAsync(async (req, res) => {
  res.send(serializeSession(await authService.setAvatar(req.user, null, requestContext(req))));
});

/** Second sign-in step. */
const verifyLogin = catchAsync(async (req, res) => {
  const { challengeToken, method, code } = req.body;
  const user = await authService.verifyTwoFactorLogin(challengeToken, method, code, requestContext(req));
  const tokens = await tokenService.generateAuthTokens(user);
  res.send({ user: serializeSession(user), tokens });
});

/** Send (or resend) the email code during sign-in — also used for "use email instead". */
const sendLoginCode = catchAsync(async (req, res) => {
  const user = await twoFactorService.readChallenge(req.body.challengeToken);
  if (!twoFactorService.enabledMethods(user).includes('email'))
    throw new ApiError(httpStatus.BAD_REQUEST, "Email codes aren't turned on for this account");
  res.send(await twoFactorService.sendEmailCode(user, 'login'));
});

/* ---- forgot password (public) ---- */
const forgotPassword = catchAsync(async (req, res) => {
  res.send(await authService.requestPasswordReset(req.body.email));
});

const verifyResetCode = catchAsync(async (req, res) => {
  res.send(await authService.verifyPasswordResetCode(req.body.email, req.body.code));
});

const resetPassword = catchAsync(async (req, res) => {
  await authService.resetPassword(req.body.resetToken, req.body.password, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

/* ---- 2FA settings for the signed-in user ---- */
const getTwoFactor = (req, res) => res.send(twoFactorService.status(req.user));

const startTotpSetup = catchAsync(async (req, res) => {
  res.send(await twoFactorService.startTotpSetup(req.user));
});

const confirmTotp = catchAsync(async (req, res) => {
  await twoFactorService.confirmTotp(req.user, req.body.code, requestContext(req));
  res.send(serializeSession(await req.user.reload()));
});

const sendEnableEmailCode = catchAsync(async (req, res) => {
  if (req.user.emailTwoFactorEnabled) throw new ApiError(httpStatus.BAD_REQUEST, 'Email codes are already turned on');
  res.send(await twoFactorService.sendEmailCode(req.user, 'enable_email'));
});

const confirmEmailMethod = catchAsync(async (req, res) => {
  await twoFactorService.confirmEmailMethod(req.user, req.body.code, requestContext(req));
  res.send(serializeSession(await req.user.reload()));
});

const disableTwoFactor = catchAsync(async (req, res) => {
  await twoFactorService.disableMethod(req.user, req.params.method, req.body.password, requestContext(req));
  res.send(serializeSession(await req.user.reload()));
});

module.exports = {
  forgotPassword,
  verifyResetCode,
  resetPassword,
  verifyLogin,
  sendLoginCode,
  getTwoFactor,
  startTotpSetup,
  confirmTotp,
  sendEnableEmailCode,
  confirmEmailMethod,
  disableTwoFactor,
  login,
  logout,
  refreshTokens,
  getMe,
  updateMe,
  changePassword,
  uploadAvatar,
  removeAvatar,
};
