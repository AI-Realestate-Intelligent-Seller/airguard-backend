const Joi = require('joi');
const { uuid } = require('./custom.validation');
const { entityTypes } = require('../config/activity');

const getActivity = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    actorId: uuid(),
    entityType: Joi.string().valid(...Object.values(entityTypes)),
    entityId: uuid(),
    action: Joi.string().trim().max(60),
    from: Joi.date().iso(),
    to: Joi.date().iso(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

module.exports = { getActivity };
