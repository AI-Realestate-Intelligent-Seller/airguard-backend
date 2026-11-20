const Joi = require('joi');
const { password, email, optionalText } = require('./custom.validation');

const login = {
  body: Joi.object().keys({
    email: email().required(),
    password: Joi.string().required(),
  }),
};

const refreshTokens = {
  body: Joi.object().keys({
    refreshToken: Joi.string().required(),
  }),
};

const logout = refreshTokens;

const updateMe = {
  body: Joi.object()
    .keys({
      firstName: Joi.string().trim().max(100),
      lastName: optionalText(100),
      phone: optionalText(30),
      jobTitle: optionalText(100),
    })
    .min(1),
};

const changePassword = {
  body: Joi.object().keys({
    currentPassword: Joi.string().required(),
    newPassword: Joi.string().required().custom(password),
  }),
};

const code = Joi.string()
  .trim()
  .pattern(/^\d{6}$/)
  .required()
  .messages({ 'string.pattern.base': 'Enter the 6-digit code' });
const challengeToken = Joi.string().required();

const verifyLogin = {
  body: Joi.object().keys({ challengeToken, method: Joi.string().valid('totp', 'email').required(), code }),
};
const sendLoginCode = { body: Joi.object().keys({ challengeToken }) };
const confirmCode = { body: Joi.object().keys({ code }) };
const disableTwoFactor = {
  params: Joi.object().keys({ method: Joi.string().valid('totp', 'email').required() }),
  body: Joi.object().keys({ password: Joi.string().required() }),
};

const forgotPassword = { body: Joi.object().keys({ email: email().required() }) };
const verifyResetCode = { body: Joi.object().keys({ email: email().required(), code }) };
const resetPassword = {
  body: Joi.object().keys({
    resetToken: Joi.string().required(),
    password: Joi.string().required().custom(password),
  }),
};

module.exports = {
  forgotPassword,
  verifyResetCode,
  resetPassword,
  login,
  refreshTokens,
  logout,
  updateMe,
  changePassword,
  verifyLogin,
  sendLoginCode,
  confirmCode,
  disableTwoFactor,
};
