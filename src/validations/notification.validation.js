const Joi = require('joi');
const { uuid } = require('./custom.validation');

const CATEGORY = Joi.string().valid('inquiries', 'sales', 'leads', 'demos', 'orders', 'support', 'account');

const getNotifications = {
  query: Joi.object().keys({
    status: Joi.string().valid('all', 'unread').default('all'),
    category: CATEGORY,
    since: Joi.date().iso(), // only newer ones: catching up after the live connection reconnects
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const markRead = {
  body: Joi.object()
    .keys({
      ids: Joi.array().items(uuid()).min(1).max(200).unique(),
      all: Joi.boolean(),
      read: Joi.boolean().default(true), // false = mark unread again
    })
    .xor('ids', 'all'),
};

const deleteNotifications = {
  body: Joi.object()
    .keys({
      ids: Joi.array().items(uuid()).min(1).max(200).unique(),
      read: Joi.boolean().valid(true), // every read notification
    })
    .xor('ids', 'read'),
};

const updatePreferences = {
  body: Joi.object()
    .keys({
      muted: Joi.array().items(CATEGORY).max(10).unique(),
      toasts: Joi.boolean(),
      sound: Joi.boolean(),
      desktop: Joi.boolean(),
    })
    .min(1),
};

module.exports = { getNotifications, markRead, deleteNotifications, updatePreferences };
