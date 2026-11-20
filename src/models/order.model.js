const { Model } = require('sequelize');
const { paginate } = require('./plugins');

const MONEY_FIELDS = ['subtotal', 'discountTotal', 'shippingFee', 'taxTotal', 'total', 'amountPaid'];

/** A sale: what the customer bought, what they owe, and how it gets to them. */
module.exports = (sequelize, DataTypes) => {
  class Order extends Model {
    static associate(models) {
      Order.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      Order.belongsTo(models.User, { foreignKey: 'ownerId', as: 'owner' });
      Order.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Order.belongsTo(models.Inquiry, { foreignKey: 'inquiryId', as: 'inquiry' });
      Order.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      Order.hasMany(models.OrderItem, { foreignKey: 'orderId', as: 'items', onDelete: 'CASCADE' });
      Order.hasMany(models.Shipment, { foreignKey: 'orderId', as: 'shipments', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `ORD-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  // a fresh object per column: Sequelize mutates attribute definitions
  const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
  Order.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      contactId: { type: DataTypes.UUID, allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      externalRef: { type: DataTypes.STRING(80), allowNull: true },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'USD' },
      subtotal: money(),
      discountTotal: money(),
      shippingFee: money(),
      taxTotal: money(),
      total: money(),
      paymentStatus: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'unpaid' },
      paymentMethod: { type: DataTypes.STRING(30), allowNull: true },
      amountPaid: money(),
      shippingAddress: { type: DataTypes.JSONB, allowNull: true },
      customerNote: { type: DataTypes.TEXT, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      ownerId: { type: DataTypes.UUID, allowNull: true },
      inquiryId: { type: DataTypes.UUID, allowNull: true },
      bookingId: { type: DataTypes.UUID, allowNull: true },
      placedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      confirmedAt: { type: DataTypes.DATE, allowNull: true },
      shippedAt: { type: DataTypes.DATE, allowNull: true },
      deliveredAt: { type: DataTypes.DATE, allowNull: true },
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Order', tableName: 'orders' }
  );

  paginate(Order);

  /** Money as numbers; items in order; fulfilment summary (units shipped / delivered). */
  Order.prototype.toJSON = function () {
    const values = { ...this.get() };
    MONEY_FIELDS.forEach((k) => {
      if (values[k] != null) values[k] = Number(values[k]);
    });
    if (values.items)
      values.items = [...values.items].sort((a, b) => a.position - b.position).map((i) => (i.toJSON ? i.toJSON() : i));
    if (values.shipments) values.shipments = [...values.shipments].map((s) => (s.toJSON ? s.toJSON() : s));
    if (values.inquiry?.toJSON) values.inquiry = values.inquiry.toJSON();
    if (values.booking?.toJSON)
      values.booking = { id: values.booking.id, reference: values.booking.reference, status: values.booking.status };
    return {
      ...values,
      reference: this.reference,
      balanceDue: Math.max(0, Number(values.total || 0) - Number(values.amountPaid || 0)),
    };
  };

  return Order;
};
