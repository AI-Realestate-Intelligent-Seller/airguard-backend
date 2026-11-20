const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { userValidation: v } = require('../../validations');
const { userController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .post(auth('users:create'), validate(v.createUser), c.createUser)
  .get(auth('users:read'), validate(v.getUsers), c.getUsers);

router.get('/stats', auth('users:read'), c.getUserStats);

router
  .route('/:userId')
  .get(auth('users:read'), validate(v.getUser), c.getUser)
  .patch(auth('users:update'), validate(v.updateUser), c.updateUser)
  .delete(auth('users:delete'), validate(v.deleteUser), c.deleteUser);

router.patch('/:userId/role', auth('users:update'), validate(v.changeRole), c.changeRole);
router.patch('/:userId/status', auth('users:update'), validate(v.setStatus), c.setStatus);
router.post('/:userId/reset-password', auth('users:update'), validate(v.resetPassword), c.resetPassword);
router.post('/:userId/reset-2fa', auth('users:update'), validate(v.revokeSessions), c.resetTwoFactor);
router.post('/:userId/revoke-sessions', auth('users:update'), validate(v.revokeSessions), c.revokeSessions);
router.get('/:userId/activity', auth('users:read'), validate(v.getUserActivity), c.getUserActivity);

module.exports = router;
