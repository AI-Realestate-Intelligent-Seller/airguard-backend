const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { values, subscriptionStatuses, subscriptionSources } = require('../config/enums');

const subscriberIdParams = Joi.object().keys({ subscriberId: uuid().required() });

const listQuery = {
  search: Joi.string().trim().allow(''),
  status: Joi.string().valid(...values(subscriptionStatuses)),
  source: Joi.string().valid(...values(subscriptionSources)),
};

const getSubscribers = {
  query: Joi.object().keys({
    ...listQuery,
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const exportSubscribers = {
  query: Joi.object().keys({
    ...listQuery,
    ids: Joi.string().pattern(/^[0-9a-fA-F-]{36}(,[0-9a-fA-F-]{36}){0,199}$/), // comma-separated: only the selected rows
  }),
};
const deleteSubscribers = { body: Joi.object().keys({ ids: Joi.array().items(uuid()).min(1).max(200).unique().required() }) };

const getStats = { query: Joi.object().keys({ days: Joi.number().integer().valid(7, 30, 90).default(30) }) };

const addSubscriber = {
  body: Joi.object().keys({
    email: email().required(),
    firstName: optionalText(100),
    source: Joi.string()
      .valid(...values(subscriptionSources))
      .default('manual'),
  }),
};

const updateSubscriber = {
  params: subscriberIdParams,
  body: Joi.object()
    .keys({ firstName: optionalText(100), source: Joi.string().valid(...values(subscriptionSources)) })
    .min(1),
};

const setStatus = {
  params: subscriberIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(subscriptionStatuses))
      .required(),
    reason: optionalText(255),
  }),
};

const deleteSubscriber = { params: subscriberIdParams };

const publicSubscribe = {
  body: Joi.object().keys({
    email: email().required(),
    firstName: optionalText(100),
    source: Joi.string().valid('website', 'checkout', 'event').default('website'),
    website: Joi.any().strip(),
  }),
};

const publicUnsubscribe = {
  body: Joi.object().keys({ token: Joi.string().hex().length(48).required(), reason: optionalText(255) }),
};

module.exports = {
  getSubscribers,
  exportSubscribers,
  deleteSubscribers,
  getStats,
  addSubscriber,
  updateSubscriber,
  setStatus,
  deleteSubscriber,
  publicSubscribe,
  publicUnsubscribe,
};
