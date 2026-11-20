const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class Inquiry extends Model {
    static associate(models) {
      Inquiry.belongsTo(models.InquiryInbox, { foreignKey: 'inboxId', as: 'inbox' });
      Inquiry.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      Inquiry.belongsTo(models.User, { foreignKey: 'assigneeId', as: 'assignee' });
      Inquiry.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Inquiry.hasMany(models.InquiryMessage, { foreignKey: 'inquiryId', as: 'messages', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `INQ-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  Inquiry.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      inboxId: { type: DataTypes.UUID, allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: false },
      channel: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'new' },
      priority: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'normal' },
      brand: { type: DataTypes.STRING(40), allowNull: true },
      productName: { type: DataTypes.STRING(150), allowNull: true },
      orderNumber: { type: DataTypes.STRING(60), allowNull: true },
      assigneeId: { type: DataTypes.UUID, allowNull: true },
      followUpAt: { type: DataTypes.DATE, allowNull: true },
      firstResponseAt: { type: DataTypes.DATE, allowNull: true },
      lastMessageAt: { type: DataTypes.DATE, allowNull: true },
      resolvedAt: { type: DataTypes.DATE, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Inquiry', tableName: 'inquiries' }
  );

  paginate(Inquiry);

  Inquiry.prototype.toJSON = function () {
    return { ...this.get(), reference: this.reference };
  };

  return Inquiry;
};
