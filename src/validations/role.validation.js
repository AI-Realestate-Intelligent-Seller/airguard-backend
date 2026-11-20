const Joi = require('joi');
const { uuid, optionalText } = require('./custom.validation');
const { assignablePermissions } = require('../config/permissions');
const { roleColors } = require('../config/roles');

const permissions = Joi.array()
  .items(Joi.string().valid(...assignablePermissions))
  .unique();

const roleIdParams = Joi.object().keys({ roleId: uuid().required() });

const createRole = {
  body: Joi.object().keys({
    name: Joi.string().trim().min(2).max(60).required(),
    description: optionalText(255),
    color: Joi.string()
      .valid(...roleColors)
      .default('slate'),
    permissions: permissions.required(),
  }),
};

const updateRole = {
  params: roleIdParams,
  body: Joi.object()
    .keys({
      name: Joi.string().trim().min(2).max(60),
      description: optionalText(255),
      color: Joi.string().valid(...roleColors),
      permissions,
    })
    .min(1),
};

const getRole = { params: roleIdParams };

module.exports = { createRole, updateRole, getRole, deleteRole: getRole };
