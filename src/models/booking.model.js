const { Model } = require('sequelize');
const { paginate } = require('./plugins');

/** A product demo: requested from the website or logged by staff, then scheduled and run. */
module.exports = (sequelize, DataTypes) => {
  class Booking extends Model {
    static associate(models) {
      Booking.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      Booking.belongsTo(models.User, { foreignKey: 'ownerId', as: 'owner' });
      Booking.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Booking.hasMany(models.BookingMember, { foreignKey: 'bookingId', as: 'members', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `DEM-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  Booking.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      contactId: { type: DataTypes.UUID, allowNull: false },
      brand: { type: DataTypes.STRING(40), allowNull: false },
      productName: { type: DataTypes.STRING(150), allowNull: true },
      type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'virtual' },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'requested' },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      preferredDate: { type: DataTypes.DATEONLY, allowNull: true },
      preferredTime: { type: DataTypes.STRING(40), allowNull: true },
      scheduledAt: { type: DataTypes.DATE, allowNull: true },
      durationMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30 },
      location: { type: DataTypes.STRING(500), allowNull: true },
      ownerId: { type: DataTypes.UUID, allowNull: true },
      customerMessage: { type: DataTypes.TEXT, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      outcome: { type: DataTypes.TEXT, allowNull: true },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true },
      completedAt: { type: DataTypes.DATE, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Booking', tableName: 'bookings' }
  );

  paginate(Booking);

  /** members → [{ id, kind: 'customer' | 'staff' | 'guest', contact | user | guest }] in their saved order */
  Booking.prototype.toJSON = function () {
    const values = this.get();
    const members = values.members
      ? [...values.members]
          .sort((a, b) => a.position - b.position)
          .map((m) => {
            if (m.contactId) return { id: m.id, kind: 'customer', contact: m.contact };
            if (m.userId) return { id: m.id, kind: 'staff', user: m.user };
            const [firstName = null, ...rest] = (m.guestName || '').trim().split(/\s+/).filter(Boolean);
            return {
              id: m.id,
              kind: 'guest',
              guest: { name: m.guestName || null, firstName, lastName: rest.join(' ') || null, email: m.guestEmail },
            };
          })
      : undefined;
    return { ...values, ...(members && { members }), reference: this.reference };
  };

  return Booking;
};
