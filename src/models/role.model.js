const { Model } = require('sequelize');
const { SUPER_ADMIN } = require('../config/roles');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class Role extends Model {
    static associate(models) {
      Role.hasMany(models.User, { foreignKey: 'roleId', as: 'users' });
    }

    /** Super Admin's permissions can never be edited. */
    get isLocked() {
      return this.slug === SUPER_ADMIN;
    }
  }

  Role.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      name: { type: DataTypes.STRING(60), allowNull: false },
      slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      description: { type: DataTypes.STRING(255), allowNull: true },
      color: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'slate' },
      permissions: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
      isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { sequelize, modelName: 'Role', tableName: 'roles' }
  );

  paginate(Role);

  Role.prototype.toJSON = function () {
    return { ...this.get(), isLocked: this.isLocked };
  };

  return Role;
};
