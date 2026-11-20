const { Model } = require('sequelize');

/** One entry in a ticket conversation. author_type: customer | staff | system. Internal notes are staff-only. */
module.exports = (sequelize, DataTypes) => {
  class TicketMessage extends Model {
    static associate(models) {
      TicketMessage.belongsTo(models.SupportTicket, { foreignKey: 'ticketId', as: 'ticket' });
      TicketMessage.belongsTo(models.User, { foreignKey: 'authorId', as: 'author' });
    }
  }

  TicketMessage.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      ticketId: { type: DataTypes.UUID, allowNull: false },
      authorType: { type: DataTypes.STRING(20), allowNull: false },
      authorId: { type: DataTypes.UUID, allowNull: true },
      body: { type: DataTypes.TEXT, allowNull: false },
      isInternal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { sequelize, modelName: 'TicketMessage', tableName: 'ticket_messages', updatedAt: false }
  );

  return TicketMessage;
};
