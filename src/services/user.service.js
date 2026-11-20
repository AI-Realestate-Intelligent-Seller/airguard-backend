const { Op, fn, col } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { User, Role, Token } = require('../models');
const ApiError = require('../utils/ApiError');
const { isSuperRole } = require('../config/permissions');
const { tokenTypes } = require('../config/tokens');
const { activityActions, entityTypes } = require('../config/activity');
const activityService = require('./activity.service');
const notificationService = require('./notification.service');
const emailService = require('./email.service');
const cache = require('./cache.service');

const roleAttributes = ['id', 'name', 'slug', 'color', 'permissions', 'isSystem'];
const roleInclude = { model: Role, as: 'role', attributes: roleAttributes };
const createdByInclude = {
  model: User,
  as: 'createdBy',
  attributes: ['id', 'firstName', 'lastName', 'email', 'avatarId', 'avatarUrl'],
};

const PROFILE_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'jobTitle', 'department'];

/** '' → null for optional text fields */
const normalize = (body) =>
  Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' && v.trim() === '' ? null : v]));

const userEntity = (user) => ({ type: entityTypes.USER, id: user.id, label: user.fullName });

/* ----------------------------------------------------------------------------
 * Access rules
 * ------------------------------------------------------------------------- */

/** Only a Super Admin may touch another Super Admin's account. */
const assertCanManage = (actor, target) => {
  if (actor && isSuperRole(target.role) && !isSuperRole(actor.role)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Only a Super Admin can manage a Super Admin account');
  }
};

/** Only a Super Admin may hand out a role with full access. */
const assertCanAssignRole = (actor, role) => {
  if (actor && isSuperRole(role) && !isSuperRole(actor.role)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Only a Super Admin can assign the Super Admin role');
  }
};

const assertNotSelf = (actor, target, message) => {
  if (actor && actor.id === target.id) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

const findRoleOrFail = async (roleId) => {
  const role = await Role.findByPk(roleId, { attributes: roleAttributes });
  if (!role) throw new ApiError(httpStatus.BAD_REQUEST, 'Selected role does not exist');
  return role;
};

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getUserById = (id) => User.findByPk(id, { include: [roleInclude] });

const getUserByEmail = (email) => User.findOne({ where: { email: email.trim().toLowerCase() }, include: [roleInclude] });

const getUserByIdOrFail = async (id) => {
  const user = await User.findByPk(id, { include: [roleInclude, createdByInclude] });
  if (!user) throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  return user;
};

/** Full profile for the details page: user + number of signed-in sessions. */
const getUserDetails = async (id) => {
  const user = await getUserByIdOrFail(id);
  const activeSessions = await Token.count({
    where: { userId: id, type: tokenTypes.REFRESH, blacklisted: false, expires: { [Op.gt]: new Date() } },
  });
  return { ...user.toJSON(), activeSessions };
};

/**
 * @param {Object} filter - { search, roleId, status: 'active'|'inactive', department }
 * @param {Object} options - { sortBy, limit, page }
 */
const queryUsers = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.roleId) where.roleId = filter.roleId;
  if (filter.department) where.department = filter.department;
  if (filter.status) where.isActive = filter.status === 'active';
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [
      { firstName: { [Op.iLike]: term } },
      { lastName: { [Op.iLike]: term } },
      { email: { [Op.iLike]: term } },
      { jobTitle: { [Op.iLike]: term } },
      { phone: { [Op.iLike]: term } },
    ];
  }
  return User.paginate(where, { ...options, include: [roleInclude] });
};

const computeUserStats = async () => {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [total, active, newThisMonth, activeToday, byRole] = await Promise.all([
    User.count(),
    User.count({ where: { isActive: true } }),
    User.count({ where: { createdAt: { [Op.gte]: monthAgo } } }),
    User.count({ where: { lastActiveAt: { [Op.gte]: dayAgo } } }),
    User.findAll({ attributes: ['roleId', [fn('COUNT', col('id')), 'count']], group: ['roleId'], raw: true }),
  ]);
  return {
    total,
    active,
    inactive: total - active,
    newThisMonth,
    activeToday,
    byRole: byRole.map((r) => ({ roleId: r.roleId, count: Number(r.count) })),
  };
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

const createUser = async (rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  if (await User.isEmailTaken(body.email)) {
    throw new ApiError(httpStatus.CONFLICT, 'A user with this email already exists');
  }
  const role = await findRoleOrFail(body.roleId);
  assertCanAssignRole(ctx.actor, role);

  const user = await User.create({ ...body, createdById: ctx.actor?.id ?? null });
  user.role = role;
  await activityService.log(ctx, {
    action: activityActions.USER_CREATED,
    description: `created user ${user.fullName} as ${role.name}`,
    entity: userEntity(user),
    metadata: { role: role.name, email: user.email },
  });
  await emailService.send('accountCreated', user.email, { user, roleName: role.name, createdBy: ctx.actor });
  return getUserByIdOrFail(user.id);
};

/** Profile fields only — role, status and password have their own endpoints. */
const updateUserById = async (userId, rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const user = await getUserByIdOrFail(userId);
  assertCanManage(ctx.actor, user);
  if (body.email && (await User.isEmailTaken(body.email, userId))) {
    throw new ApiError(httpStatus.CONFLICT, 'A user with this email already exists');
  }

  const changes = {};
  PROFILE_FIELDS.forEach((field) => {
    if (body[field] === undefined) return;
    const before = user[field] ?? null;
    user[field] = body[field];
    const after = user[field] ?? null;
    if (before !== after) changes[field] = [before, after];
  });
  if (!Object.keys(changes).length) return user;

  await user.save();
  await activityService.log(ctx, {
    action: activityActions.USER_UPDATED,
    description: `updated the profile of ${user.fullName}`,
    entity: userEntity(user),
    metadata: { changes },
  });
  return getUserByIdOrFail(user.id);
};

const revokeSessions = (userId) => Token.destroy({ where: { userId, type: tokenTypes.REFRESH } });

const changeUserRole = async (userId, roleId, ctx = {}) => {
  const user = await getUserByIdOrFail(userId);
  assertNotSelf(ctx.actor, user, 'You cannot change your own role');
  assertCanManage(ctx.actor, user);
  const role = await findRoleOrFail(roleId);
  assertCanAssignRole(ctx.actor, role);
  if (user.roleId === role.id) return user;

  const previous = user.role;
  user.roleId = role.id;
  await user.save();
  await activityService.log(ctx, {
    action: activityActions.USER_ROLE_CHANGED,
    description: `changed the role of ${user.fullName} from ${previous?.name ?? '—'} to ${role.name}`,
    entity: userEntity(user),
    metadata: { from: { id: previous?.id, name: previous?.name }, to: { id: role.id, name: role.name } },
  });
  await notificationService.notify({
    to: user.id,
    type: 'account.role_changed',
    title: `Your role is now ${role.name}`,
    body: `It was ${previous?.name ?? 'not set'}. What you can see and do in the CRM changed with it.`,
    link: '/profile/permissions',
    entity: { type: 'user', id: user.id },
    actor: ctx.actor || null,
  });
  return getUserByIdOrFail(user.id);
};

const setUserStatus = async (userId, isActive, ctx = {}) => {
  const user = await getUserByIdOrFail(userId);
  assertNotSelf(ctx.actor, user, 'You cannot change the status of your own account');
  assertCanManage(ctx.actor, user);
  if (user.isActive === isActive) return user;

  user.isActive = isActive;
  await user.save();
  if (!isActive) await revokeSessions(user.id); // sign them out everywhere
  await activityService.log(ctx, {
    action: isActive ? activityActions.USER_ACTIVATED : activityActions.USER_DEACTIVATED,
    description: `${isActive ? 'activated' : 'deactivated'} the account of ${user.fullName}`,
    entity: userEntity(user),
  });
  return getUserByIdOrFail(user.id);
};

const resetUserPassword = async (userId, password, ctx = {}) => {
  const user = await getUserByIdOrFail(userId);
  assertCanManage(ctx.actor, user);
  user.password = password; // hashed by the model hook
  await user.save();
  await revokeSessions(user.id);
  await activityService.log(ctx, {
    action: activityActions.USER_PASSWORD_RESET,
    description: `reset the password of ${user.fullName}`,
    entity: userEntity(user),
  });
  await emailService.send('passwordReset', user.email, { user, resetBy: ctx.actor });
};

const revokeUserSessions = async (userId, ctx = {}) => {
  const user = await getUserByIdOrFail(userId);
  assertCanManage(ctx.actor, user);
  const count = await revokeSessions(user.id);
  await activityService.log(ctx, {
    action: activityActions.USER_SESSIONS_REVOKED,
    description: `signed ${user.fullName} out of all sessions`,
    entity: userEntity(user),
    metadata: { sessions: count },
  });
  return count;
};

const deleteUserById = async (userId, ctx = {}) => {
  const user = await getUserByIdOrFail(userId);
  assertNotSelf(ctx.actor, user, 'You cannot delete your own account');
  assertCanManage(ctx.actor, user);
  await user.destroy();
  await activityService.log(ctx, {
    action: activityActions.USER_DELETED,
    description: `deleted user ${user.fullName}`,
    entity: userEntity(user),
    metadata: { email: user.email, role: user.role?.name },
  });
};

/** 5 aggregate queries; the same for everyone, so one key. */
const getUserStats = cache.cached(() => 'user:stats', { tags: ['users'] }, computeUserStats);

module.exports = {
  assertCanManage,
  roleInclude,
  getUserById,
  getUserByEmail,
  getUserByIdOrFail,
  getUserDetails,
  queryUsers,
  getUserStats,
  resetUserPassword,
  revokeUserSessions,
  // every write below drops the 'users' tag once it succeeds
  ...cache.invalidating(['users'], {
    createUser,
    updateUserById,
    changeUserRole,
    setUserStatus,
    deleteUserById,
  }),
};
