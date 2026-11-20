const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class Organization extends Model {
    static associate(models) {
      Organization.hasMany(models.Contact, { foreignKey: 'organizationId', as: 'contacts' });
    }
  }

  Organization.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      website: { type: DataTypes.STRING(255), allowNull: true },
      phone: { type: DataTypes.STRING(30), allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Organization', tableName: 'organizations' }
  );

  paginate(Organization);
  return Organization;
};
