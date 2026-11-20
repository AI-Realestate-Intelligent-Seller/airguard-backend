const { Model } = require('sequelize');

/** One-time code sent by email (2FA). Only the SHA-256 hash is stored. */
module.exports = (sequelize, DataTypes) => {
  class VerificationCode extends Model {}

  VerificationCode.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.UUID, allowNull: false },
      purpose: { type: DataTypes.STRING(30), allowNull: false },
      codeHash: { type: DataTypes.STRING(64), allowNull: false },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      consumedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: 'VerificationCode', tableName: 'verification_codes', updatedAt: false }
  );

  return VerificationCode;
};
