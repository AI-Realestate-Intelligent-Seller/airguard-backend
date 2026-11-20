const Joi = require('joi');
const { uuid } = require('./custom.validation');
const { assignablePermissions } = require('../config/permissions');

const getStaff = {
  query: Joi.object().keys({
    permission: Joi.string()
      .valid(...assignablePermissions)
      .description('Only staff whose role grants this permission'),
  }),
};
const getMedia = { params: Joi.object().keys({ mediaId: uuid().required() }) };
const search = {
  query: Joi.object().keys({
    q: Joi.string().trim().min(2).max(100).required().description('Search text'),
    limit: Joi.number().integer().min(1).max(10).default(5).description('Max results per record type'),
  }),
};
const unsubscribePage = { query: Joi.object().keys({ token: Joi.string().hex().length(48).required() }) };

module.exports = { getStaff, getMedia, search, unsubscribePage };
