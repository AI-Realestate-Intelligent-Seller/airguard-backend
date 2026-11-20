const { Model } = require('sequelize');
const { tokenTypes } = require('../config/tokens');

module.exports = (sequelize, DataTypes) => {
  class Token extends Model {
    static associate(models) {
      Token.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    }
  }

  Token.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      token: { type: DataTypes.TEXT, allowNull: false },
      userId: { type: DataTypes.UUID, allowNull: false },
      type: { type: DataTypes.ENUM(tokenTypes.REFRESH, tokenTypes.RESET_PASSWORD), allowNull: false },
      expires: { type: DataTypes.DATE, allowNull: false },
      blacklisted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    {
      sequelize,
      modelName: 'Token',
      tableName: 'tokens',
    }
  );

  return Token;
};
