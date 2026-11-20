/**
 * Sequelize instance + model registry.
 * Register every new model in `modelDefiners`; associations are wired automatically.
 */
const { Sequelize, DataTypes } = require('sequelize');
const dbConfig = require('../config/database');
const config = require('../config/config');

const { url, ...options } = dbConfig[config.env];
const sequelize = new Sequelize(url, options);

const modelDefiners = [
  require('./role.model'),
  require('./user.model'),
  require('./token.model'),
  require('./activityLog.model'),
  require('./organization.model'),
  require('./contact.model'),
  require('./mediaFile.model'),
  require('./booking.model'),
  require('./bookingMember.model'),
  require('./supportTicket.model'),
  require('./ticketMessage.model'),
  require('./newsletterSubscription.model'),
  require('./book.model'),
  require('./article.model'),
  require('./inquiryInboxMember.model'),
  require('./inquiryInbox.model'),
  require('./inquiry.model'),
  require('./inquiryMessage.model'),
  require('./inquiryAttachment.model'),
  require('./order.model'),
  require('./orderItem.model'),
  require('./shipment.model'),
  require('./brand.model'),
  require('./product.model'),
  require('./productMedia.model'),
  require('./lead.model'),
  require('./deal.model'),
  require('./dealItem.model'),
  require('./dealContact.model'),
  require('./leadContact.model'),
  require('./proposal.model'),
  require('./proposalFile.model'),
  require('./notification.model'),
  require('./verificationCode.model'),
];

const models = {};
modelDefiners.forEach((define) => {
  const model = define(sequelize, DataTypes);
  models[model.name] = model;
});

Object.values(models).forEach((model) => {
  if (typeof model.associate === 'function') model.associate(models);
});

module.exports = {
  sequelize,
  Sequelize,
  ...models,
};
