const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { userService, activityService, twoFactorService } = require('../services');

const createUser = catchAsync(async (req, res) => {
  const user = await userService.createUser(req.body, requestContext(req));
  res.status(httpStatus.CREATED).send(user);
});

const getUsers = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const result = await userService.queryUsers(
    pick(query, ['search', 'roleId', 'status', 'department']),
    pick(query, ['sortBy', 'limit', 'page'])
  );
  res.send(result);
});

const getUserStats = catchAsync(async (req, res) => {
  res.send(await userService.getUserStats());
});

const getUser = catchAsync(async (req, res) => {
  res.send(await userService.getUserDetails(req.params.userId));
});

const updateUser = catchAsync(async (req, res) => {
  res.send(await userService.updateUserById(req.params.userId, req.body, requestContext(req)));
});

const changeRole = catchAsync(async (req, res) => {
  res.send(await userService.changeUserRole(req.params.userId, req.body.roleId, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await userService.setUserStatus(req.params.userId, req.body.isActive, requestContext(req)));
});

const resetPassword = catchAsync(async (req, res) => {
  await userService.resetUserPassword(req.params.userId, req.body.password, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const revokeSessions = catchAsync(async (req, res) => {
  const revoked = await userService.revokeUserSessions(req.params.userId, requestContext(req));
  res.send({ revoked });
});

const resetTwoFactor = catchAsync(async (req, res) => {
  const user = await userService.getUserByIdOrFail(req.params.userId);
  userService.assertCanManage(req.user, user);
  await twoFactorService.resetForUser(user, requestContext(req));
  res.send(await userService.getUserDetails(user.id));
});

const deleteUser = catchAsync(async (req, res) => {
  await userService.deleteUserById(req.params.userId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getUserActivity = catchAsync(async (req, res) => {
  const { params, query } = req.validated;
  await userService.getUserByIdOrFail(params.userId);
  res.send(await activityService.queryUserActivity(params.userId, query.scope, pick(query, ['limit', 'page'])));
});

module.exports = {
  createUser,
  getUsers,
  getUserStats,
  getUser,
  updateUser,
  changeRole,
  setStatus,
  resetPassword,
  revokeSessions,
  deleteUser,
  getUserActivity,
  resetTwoFactor,
};
