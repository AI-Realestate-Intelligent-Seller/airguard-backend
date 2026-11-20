const { Model } = require('sequelize');
const { paginate } = require('./plugins');

/** Something a person should know about, shown in the CRM (bell, toasts, notifications page). */
module.exports = (sequelize, DataTypes) => {
  class Notification extends Model {
    static associate(models) {
      Notification.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      Notification.belongsTo(models.User, { foreignKey: 'actorId', as: 'actor' });
    }
  }

  Notification.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.UUID, allowNull: false },
      type: { type: DataTypes.STRING(40), allowNull: false },
      category: { type: DataTypes.STRING(20), allowNull: false },
      title: { type: DataTypes.STRING(200), allowNull: false },
      body: { type: DataTypes.STRING(500), allowNull: true },
      link: { type: DataTypes.STRING(300), allowNull: true },
      entityType: { type: DataTypes.STRING(40), allowNull: true },
      entityId: { type: DataTypes.UUID, allowNull: true },
      actorId: { type: DataTypes.UUID, allowNull: true },
      actorName: { type: DataTypes.STRING(150), allowNull: true },
      readAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'Notification', tableName: 'notifications', updatedAt: false }
  );

  paginate(Notification);

  Notification.prototype.toJSON = function () {
    const v = { ...this.get() };
    return { ...v, read: !!v.readAt };
  };

  return Notification;
};
