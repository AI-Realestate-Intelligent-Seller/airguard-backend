const crypto = require('crypto');
const { Model } = require('sequelize');
const { paginate, toJSON } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class NewsletterSubscription extends Model {
    static associate(models) {
      NewsletterSubscription.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
    }

    static newToken() {
      return crypto.randomBytes(24).toString('hex');
    }
  }

  NewsletterSubscription.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      email: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
        set(value) {
          this.setDataValue('email', value?.trim().toLowerCase());
        },
      },
      firstName: { type: DataTypes.STRING(100), allowNull: true },
      contactId: { type: DataTypes.UUID, allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'subscribed' },
      source: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'manual' },
      subscribedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      unsubscribedAt: { type: DataTypes.DATE, allowNull: true },
      unsubscribeReason: { type: DataTypes.STRING(255), allowNull: true },
      unsubscribeToken: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        defaultValue: () => NewsletterSubscription.newToken(),
      },
      consentIp: { type: DataTypes.STRING(64), allowNull: true },
    },
    { sequelize, modelName: 'NewsletterSubscription', tableName: 'newsletter_subscriptions' }
  );

  paginate(NewsletterSubscription);
  toJSON(NewsletterSubscription, ['unsubscribeToken']);
  return NewsletterSubscription;
};
