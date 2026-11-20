const Joi = require('joi');

const getOverview = {
  query: Joi.object().keys({ days: Joi.number().integer().valid(7, 30, 90, 365).default(30) }),
};

module.exports = { getOverview };
