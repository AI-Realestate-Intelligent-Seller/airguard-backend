const { Model } = require('sequelize');

/** A file from a received email. `data` is excluded from default queries — select it explicitly. */
module.exports = (sequelize, DataTypes) => {
  class InquiryAttachment extends Model {
    static associate(models) {
      InquiryAttachment.belongsTo(models.Inquiry, { foreignKey: 'inquiryId', as: 'inquiry' });
      InquiryAttachment.belongsTo(models.InquiryMessage, { foreignKey: 'messageId', as: 'message' });
    }
  }

  InquiryAttachment.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      inquiryId: { type: DataTypes.UUID, allowNull: false },
      messageId: { type: DataTypes.UUID, allowNull: false },
      filename: { type: DataTypes.STRING(255), allowNull: false },
      mimeType: { type: DataTypes.STRING(150), allowNull: false },
      size: { type: DataTypes.INTEGER, allowNull: false },
      data: { type: DataTypes.BLOB, allowNull: true },
      skippedReason: { type: DataTypes.STRING(200), allowNull: true },
      // false when the file was listed but not stored (too large…); also serialized inside messages
      available: {
        type: DataTypes.VIRTUAL,
        get() {
          return !this.getDataValue('skippedReason');
        },
      },
    },
    {
      sequelize,
      modelName: 'InquiryAttachment',
      tableName: 'inquiry_attachments',
      updatedAt: false,
      defaultScope: { attributes: { exclude: ['data'] } },
    }
  );

  InquiryAttachment.prototype.toJSON = function () {
    const { data, ...rest } = this.get();
    return rest;
  };

  return InquiryAttachment;
};
