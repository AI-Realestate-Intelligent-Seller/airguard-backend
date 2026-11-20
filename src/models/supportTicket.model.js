const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class SupportTicket extends Model {
    static associate(models) {
      SupportTicket.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      SupportTicket.belongsTo(models.User, { foreignKey: 'assigneeId', as: 'assignee' });
      SupportTicket.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      SupportTicket.hasMany(models.TicketMessage, { foreignKey: 'ticketId', as: 'messages', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `TCK-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  SupportTicket.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: false },
      brand: { type: DataTypes.STRING(40), allowNull: true },
      productName: { type: DataTypes.STRING(150), allowNull: true },
      category: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'question' },
      priority: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'normal' },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'new' },
      channel: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      assigneeId: { type: DataTypes.UUID, allowNull: true },
      firstResponseAt: { type: DataTypes.DATE, allowNull: true },
      lastMessageAt: { type: DataTypes.DATE, allowNull: true },
      resolvedAt: { type: DataTypes.DATE, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'SupportTicket', tableName: 'support_tickets' }
  );

  paginate(SupportTicket);

  SupportTicket.prototype.toJSON = function () {
    return { ...this.get(), reference: this.reference };
  };

  return SupportTicket;
};
