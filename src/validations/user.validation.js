const Joi = require('joi');
const { password, uuid, email, optionalText } = require('./custom.validation');

const userIdParams = Joi.object().keys({ userId: uuid().required() });

const createUser = {
  body: Joi.object().keys({
    firstName: Joi.string().trim().max(100).required(),
    lastName: optionalText(100),
    email: email().required(),
    phone: optionalText(30),
    jobTitle: optionalText(100),
    department: optionalText(100),
    roleId: uuid().required(),
    password: Joi.string().required().custom(password),
    isActive: Joi.boolean().default(true),
  }),
};

const getUsers = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    roleId: uuid(),
    status: Joi.string().valid('active', 'inactive'),
    department: Joi.string().trim().max(100),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const getUser = { params: userIdParams };

const updateUser = {
  params: userIdParams,
  body: Joi.object()
    .keys({
      firstName: Joi.string().trim().max(100),
      lastName: optionalText(100),
      email: email(),
      phone: optionalText(30),
      jobTitle: optionalText(100),
      department: optionalText(100),
    })
    .min(1),
};

const changeRole = {
  params: userIdParams,
  body: Joi.object().keys({ roleId: uuid().required() }),
};

const setStatus = {
  params: userIdParams,
  body: Joi.object().keys({ isActive: Joi.boolean().required() }),
};

const resetPassword = {
  params: userIdParams,
  body: Joi.object().keys({ password: Joi.string().required().custom(password) }),
};

const getUserActivity = {
  params: userIdParams,
  query: Joi.object().keys({
    scope: Joi.string().valid('all', 'performed', 'received').default('all'),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

module.exports = {
  createUser,
  getUsers,
  getUser,
  updateUser,
  changeRole,
  setStatus,
  resetPassword,
  revokeSessions: getUser,
  deleteUser: getUser,
  getUserActivity,
};
