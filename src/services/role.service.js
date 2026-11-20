const { status: httpStatus } = require('http-status');
const { Role, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { activityActions, entityTypes } = require('../config/activity');
const activityService = require('./activity.service');
const { SYSTEM_ROLE_ORDER } = require('../config/roles');

const slugify = (name) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const userCountAttribute = [
  sequelize.literal('(SELECT COUNT(*)::int FROM users u WHERE u.role_id = "Role"."id")'),
  'userCount',
];

/** All roles with their user counts — system roles first, then by name. */
const listRoles = () =>
  Role.findAll({
    attributes: { include: [userCountAttribute] },
    order: [
      ['isSystem', 'DESC'],
      // built-in roles in a fixed order; custom roles (not in the list) by creation date
      [
        sequelize.literal(
          `array_position(ARRAY[${SYSTEM_ROLE_ORDER.map((slug) => sequelize.escape(slug)).join(',')}]::text[], "Role"."slug")`
        ),
        'ASC NULLS LAST',
      ],
      ['createdAt', 'ASC'],
    ],
  });

const getRoleById = async (id) => {
  const role = await Role.findByPk(id, { attributes: { include: [userCountAttribute] } });
  if (!role) throw new ApiError(httpStatus.NOT_FOUND, 'Role not found');
  return role;
};

const diffPermissions = (before, after) => ({
  added: after.filter((p) => !before.includes(p)),
  removed: before.filter((p) => !after.includes(p)),
});

const emptyToNull = (body) => ({ ...body, ...(body.description === '' && { description: null }) });

const createRole = async (rawBody, ctx) => {
  const body = emptyToNull(rawBody);
  const slug = slugify(body.name);
  if (!slug) throw new ApiError(httpStatus.BAD_REQUEST, 'Role name must contain letters or numbers');
  if (await Role.findOne({ where: { slug } })) {
    throw new ApiError(httpStatus.CONFLICT, 'A role with this name already exists');
  }
  const role = await Role.create({ ...body, slug, isSystem: false });
  await activityService.log(ctx, {
    action: activityActions.ROLE_CREATED,
    description: `created role ${role.name}`,
    entity: { type: entityTypes.ROLE, id: role.id, label: role.name },
    metadata: { permissions: role.permissions },
  });
  return getRoleById(role.id);
};

const updateRole = async (id, rawBody, ctx) => {
  const body = emptyToNull(rawBody);
  const role = await getRoleById(id);

  if (role.isLocked && body.permissions) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Super Admin permissions cannot be changed');
  }
  if (role.isSystem && body.name && body.name !== role.name) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Built-in roles cannot be renamed');
  }
  if (body.name && !role.isSystem) {
    const slug = slugify(body.name);
    const clash = await Role.findOne({ where: { slug } });
    if (clash && clash.id !== role.id) throw new ApiError(httpStatus.CONFLICT, 'A role with this name already exists');
    // eslint-disable-next-line no-param-reassign
    body.slug = slug;
  }

  const before = [...role.permissions];
  role.set(body);
  const changed = role.changed() || [];
  await role.save();

  if (changed.length) {
    const metadata = {};
    if (body.permissions) metadata.permissions = diffPermissions(before, role.permissions);
    await activityService.log(ctx, {
      action: activityActions.ROLE_UPDATED,
      description: `updated role ${role.name}`,
      entity: { type: entityTypes.ROLE, id: role.id, label: role.name },
      metadata: { fields: changed, ...metadata },
    });
  }
  return getRoleById(role.id);
};

const deleteRole = async (id, ctx) => {
  const role = await getRoleById(id);
  if (role.isSystem) throw new ApiError(httpStatus.BAD_REQUEST, 'Built-in roles cannot be deleted');
  const inUse = await User.count({ where: { roleId: role.id } });
  if (inUse) {
    throw new ApiError(httpStatus.CONFLICT, `This role is assigned to ${inUse} user(s). Move them to another role first.`);
  }
  await role.destroy();
  await activityService.log(ctx, {
    action: activityActions.ROLE_DELETED,
    description: `deleted role ${role.name}`,
    entity: { type: entityTypes.ROLE, id: role.id, label: role.name },
  });
};

module.exports = { listRoles, getRoleById, createRole, updateRole, deleteRole, diffPermissions };
