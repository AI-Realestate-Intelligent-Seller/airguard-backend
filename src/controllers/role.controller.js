const { status: httpStatus } = require('http-status');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { roleService } = require('../services');
const { modules, actionLabels } = require('../config/permissions');

const getRoles = catchAsync(async (req, res) => {
  res.send(await roleService.listRoles());
});

const getRole = catchAsync(async (req, res) => {
  res.send(await roleService.getRoleById(req.params.roleId));
});

const createRole = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await roleService.createRole(req.body, requestContext(req)));
});

const updateRole = catchAsync(async (req, res) => {
  res.send(await roleService.updateRole(req.params.roleId, req.body, requestContext(req)));
});

const deleteRole = catchAsync(async (req, res) => {
  await roleService.deleteRole(req.params.roleId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

/** Permission catalogue for building the role editor. */
const getPermissionCatalog = (req, res) => {
  res.send({ modules, actionLabels });
};

module.exports = { getRoles, getRole, createRole, updateRole, deleteRole, getPermissionCatalog };
