const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const config = require('../../config/config');
const { authLimiter: limiter } = require('../../middlewares/rateLimiter');
const { singleImage } = require('../../middlewares/upload');
const { authValidation } = require('../../validations');
const { authController } = require('../../controllers');

const router = express.Router();

const authLimiter = config.env === 'test' ? (req, res, next) => next() : limiter;

router.post('/login', authLimiter, validate(authValidation.login), authController.login);
// two-factor sign-in (second step)
router.post('/login/verify', authLimiter, validate(authValidation.verifyLogin), authController.verifyLogin);
router.post('/login/send-code', authLimiter, validate(authValidation.sendLoginCode), authController.sendLoginCode);

// forgot password: email code → reset token → new password
router.post('/forgot-password', authLimiter, validate(authValidation.forgotPassword), authController.forgotPassword);
router.post(
  '/forgot-password/verify',
  authLimiter,
  validate(authValidation.verifyResetCode),
  authController.verifyResetCode
);
router.post('/reset-password', authLimiter, validate(authValidation.resetPassword), authController.resetPassword);

router.post('/logout', validate(authValidation.logout), authController.logout);
router.post('/refresh-tokens', validate(authValidation.refreshTokens), authController.refreshTokens);

router
  .route('/me')
  .get(auth(), authController.getMe)
  .patch(auth(), validate(authValidation.updateMe), authController.updateMe);

// profile picture: multipart field "file" (JPG/PNG/WebP/AVIF/GIF, ≤ 4 MB)
router.route('/me/avatar').put(auth(), singleImage, authController.uploadAvatar).delete(auth(), authController.removeAvatar);

// two-factor settings
router.get('/2fa', auth(), authController.getTwoFactor);
router.post('/2fa/totp/setup', auth(), authController.startTotpSetup);
router.post('/2fa/totp/confirm', auth(), validate(authValidation.confirmCode), authController.confirmTotp);
router.post('/2fa/email/send-code', auth(), authController.sendEnableEmailCode);
router.post('/2fa/email/confirm', auth(), validate(authValidation.confirmCode), authController.confirmEmailMethod);
router.post('/2fa/:method/disable', auth(), validate(authValidation.disableTwoFactor), authController.disableTwoFactor);

router.post('/change-password', auth(), validate(authValidation.changePassword), authController.changePassword);

module.exports = router;
