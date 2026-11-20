const { Model } = require('sequelize');

/**
 * Someone attending a demo: a customer contact, an AirGuard team member with a CRM account, or a
 * team member invited by email (guest_email) who joins from outside the CRM. Exactly one is set.
 */
module.exports = (sequelize, DataTypes) => {
  class BookingMember extends Model {
    static associate(models) {
      BookingMember.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      BookingMember.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      BookingMember.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    }
  }

  BookingMember.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      bookingId: { type: DataTypes.UUID, allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: true },
      userId: { type: DataTypes.UUID, allowNull: true },
      guestEmail: { type: DataTypes.STRING(254), allowNull: true },
      guestName: { type: DataTypes.STRING(120), allowNull: true },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'BookingMember', tableName: 'booking_members', updatedAt: false }
  );

  return BookingMember;
};
