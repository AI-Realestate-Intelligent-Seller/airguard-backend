const { Model } = require('sequelize');

/** An inbox groups one kind of inquiry and has a team that new inquiries rotate between. */
module.exports = (sequelize, DataTypes) => {
  class InquiryInbox extends Model {
    static associate(models) {
      InquiryInbox.belongsToMany(models.User, {
        through: models.InquiryInboxMember,
        foreignKey: 'inboxId',
        otherKey: 'userId',
        as: 'members',
      });
      InquiryInbox.hasMany(models.Inquiry, { foreignKey: 'inboxId', as: 'inquiries' });
      models.User.belongsToMany(InquiryInbox, {
        through: models.InquiryInboxMember,
        foreignKey: 'userId',
        otherKey: 'inboxId',
        as: 'inquiryInboxes',
      });
    }
  }

  InquiryInbox.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      key: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(80), allowNull: false },
      description: { type: DataTypes.STRING(300), allowNull: true },
      icon: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'inbox' },
      color: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'navy' },
      isPublic: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      autoAssign: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createsDeals: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      lastAssignedUserId: { type: DataTypes.UUID, allowNull: true },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'InquiryInbox', tableName: 'inquiry_inboxes' }
  );

  return InquiryInbox;
};
