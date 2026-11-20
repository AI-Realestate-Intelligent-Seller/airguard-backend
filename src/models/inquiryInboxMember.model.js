const { Model } = require('sequelize');

/** Inbox team membership (join table). */
module.exports = (sequelize, DataTypes) => {
  class InquiryInboxMember extends Model {}

  InquiryInboxMember.init(
    {
      inboxId: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      userId: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
    },
    { sequelize, modelName: 'InquiryInboxMember', tableName: 'inquiry_inbox_members', updatedAt: false }
  );

  return InquiryInboxMember;
};
