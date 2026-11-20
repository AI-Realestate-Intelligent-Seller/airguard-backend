const { status: httpStatus } = require('http-status');
const { User, Role } = require('../models');
const ApiError = require('../utils/ApiError');
const { hasPermission } = require('../config/permissions');

const staffAttributes = [
  'id',
  'firstName',
  'lastName',
  'email',
  'jobTitle',
  'lastActiveAt',
  'isActive',
  'avatarId',
  'avatarUrl',
];
const staffInclude = { model: Role, as: 'role', attributes: ['id', 'name', 'color', 'permissions'] };

/** Light user shape embedded in records (owner, assignee, author). */
const userSummaryAttributes = ['id', 'firstName', 'lastName', 'email', 'jobTitle', 'avatarId', 'avatarUrl'];

/**
 * Active team members whose role grants `permission` — used for owner/assignee pickers,
 * so people without users:read can still assign work.
 */
const listStaff = async (permission) => {
  const users = await User.findAll({
    where: { isActive: true },
    attributes: staffAttributes,
    include: [staffInclude],
    order: [
      ['firstName', 'ASC'],
      ['lastName', 'ASC'],
    ],
  });
  return users
    .filter((u) => !permission || hasPermission(u.role?.permissions, permission))
    .map((u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      fullName: u.fullName,
      email: u.email,
      jobTitle: u.jobTitle,
      lastActiveAt: u.lastActiveAt,
      isActive: u.isActive,
      avatarUrl: u.avatarUrl,
      role: u.role ? { id: u.role.id, name: u.role.name, color: u.role.color } : null,
    }));
};

/** Validate that `userId` is an active member who can work on `permission` records. */
const assertAssignable = async (userId, permission, what = 'this') => {
  const user = await User.findByPk(userId, { include: [staffInclude] });
  if (!user || !user.isActive) throw new ApiError(httpStatus.BAD_REQUEST, 'Selected team member is not available');
  if (!hasPermission(user.role?.permissions, permission)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${user.fullName} doesn't have access to ${what}`);
  }
  return user;
};

module.exports = { listStaff, assertAssignable, userSummaryAttributes };
