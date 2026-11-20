const bcrypt = require('bcryptjs');
const { Model } = require('sequelize');
const { paginate, toJSON } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class User extends Model {
    static associate(models) {
      User.belongsTo(models.Role, { foreignKey: 'roleId', as: 'role' });
      User.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      User.hasMany(models.Token, { foreignKey: 'userId', as: 'tokens', onDelete: 'CASCADE' });
    }

    /** Check if an email is taken (optionally excluding one user id) */
    static async isEmailTaken(email, excludeUserId) {
      const user = await User.findOne({ where: { email: email.trim().toLowerCase() } });
      return !!user && user.id !== excludeUserId;
    }

    async isPasswordMatch(password) {
      return bcrypt.compare(password, this.password);
    }

    /** Permissions granted through the user's role (role must be loaded). */
    get permissions() {
      return this.role?.permissions ?? [];
    }
  }

  User.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      firstName: { type: DataTypes.STRING(100), allowNull: false },
      lastName: { type: DataTypes.STRING(100), allowNull: true },
      email: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
        set(value) {
          this.setDataValue('email', value?.trim().toLowerCase());
        },
      },
      password: { type: DataTypes.STRING(255), allowNull: false },
      roleId: { type: DataTypes.UUID, allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: true },
      jobTitle: { type: DataTypes.STRING(100), allowNull: true },
      department: { type: DataTypes.STRING(100), allowNull: true },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
      lastLoginAt: { type: DataTypes.DATE, allowNull: true },
      lastActiveAt: { type: DataTypes.DATE, allowNull: true },
      notificationPrefs: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      avatarId: { type: DataTypes.UUID, allowNull: true },
      // two-factor authentication (secrets are encrypted; never serialized)
      totpSecret: { type: DataTypes.TEXT, allowNull: true },
      totpPendingSecret: { type: DataTypes.TEXT, allowNull: true },
      totpEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      totpLastStep: { type: DataTypes.BIGINT, allowNull: true },
      emailTwoFactorEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      /** Profile picture URL (served by GET /media/:id), null when none. Select avatarId to get it. */
      avatarUrl: {
        type: DataTypes.VIRTUAL,
        get() {
          const id = this.getDataValue('avatarId');
          return id ? `/api/v1/media/${id}` : null;
        },
      },
      fullName: {
        type: DataTypes.VIRTUAL,
        get() {
          return [this.firstName, this.lastName].filter(Boolean).join(' ');
        },
      },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'users',
      hooks: {
        beforeSave: async (user) => {
          if (user.changed('password')) {
            // eslint-disable-next-line no-param-reassign
            user.password = await bcrypt.hash(user.password, 10);
          }
        },
      },
    }
  );

  paginate(User);
  toJSON(User, ['password', 'totpSecret', 'totpPendingSecret', 'totpLastStep']);

  return User;
};
