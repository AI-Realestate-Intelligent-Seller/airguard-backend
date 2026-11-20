const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class ActivityLog extends Model {
    static associate(models) {
      ActivityLog.belongsTo(models.User, { foreignKey: 'actorId', as: 'actor' });
    }
  }

  ActivityLog.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      actorId: { type: DataTypes.UUID, allowNull: true },
      actorName: { type: DataTypes.STRING(255), allowNull: true },
      action: { type: DataTypes.STRING(60), allowNull: false },
      entityType: { type: DataTypes.STRING(40), allowNull: true },
      entityId: { type: DataTypes.UUID, allowNull: true },
      entityLabel: { type: DataTypes.STRING(255), allowNull: true },
      description: { type: DataTypes.STRING(500), allowNull: false },
      metadata: { type: DataTypes.JSONB, allowNull: true },
      ip: { type: DataTypes.STRING(64), allowNull: true },
      userAgent: { type: DataTypes.STRING(500), allowNull: true },
    },
    {
      sequelize,
      modelName: 'ActivityLog',
      tableName: 'activity_logs',
      updatedAt: false, // append-only
    }
  );

  paginate(ActivityLog);

  return ActivityLog;
};
