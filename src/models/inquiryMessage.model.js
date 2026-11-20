const { Model } = require('sequelize');

/**
 * One entry in an inquiry conversation. authorType: customer | staff | system.
 * Internal notes are staff-only. emailMessageId threads email replies back to the inquiry.
 */
module.exports = (sequelize, DataTypes) => {
  class InquiryMessage extends Model {
    static associate(models) {
      InquiryMessage.belongsTo(models.Inquiry, { foreignKey: 'inquiryId', as: 'inquiry' });
      InquiryMessage.belongsTo(models.User, { foreignKey: 'authorId', as: 'author' });
      InquiryMessage.hasMany(models.InquiryAttachment, { foreignKey: 'messageId', as: 'attachments', onDelete: 'CASCADE' });
    }
  }

  InquiryMessage.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      inquiryId: { type: DataTypes.UUID, allowNull: false },
      authorType: { type: DataTypes.STRING(20), allowNull: false },
      authorId: { type: DataTypes.UUID, allowNull: true },
      body: { type: DataTypes.TEXT, allowNull: false },
      isInternal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      channel: { type: DataTypes.STRING(20), allowNull: true },
      emailMessageId: { type: DataTypes.STRING(300), allowNull: true },
      emailFrom: { type: DataTypes.STRING(254), allowNull: true }, // sender of a received email
      emailCc: { type: DataTypes.ARRAY(DataTypes.STRING(254)), allowNull: true },
      emailBcc: { type: DataTypes.ARRAY(DataTypes.STRING(254)), allowNull: true },
    },
    { sequelize, modelName: 'InquiryMessage', tableName: 'inquiry_messages', updatedAt: false }
  );

  return InquiryMessage;
};
