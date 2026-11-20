const { Model } = require('sequelize');

/** A delivery for an order: carrier, tracking and status. `items` = [{ orderItemId, quantity }]. */
module.exports = (sequelize, DataTypes) => {
  class Shipment extends Model {
    static associate(models) {
      Shipment.belongsTo(models.Order, { foreignKey: 'orderId', as: 'order' });
      Shipment.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
    }
  }

  Shipment.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      orderId: { type: DataTypes.UUID, allowNull: false },
      carrier: { type: DataTypes.STRING(40), allowNull: false },
      carrierName: { type: DataTypes.STRING(80), allowNull: true },
      trackingNumber: { type: DataTypes.STRING(120), allowNull: true },
      trackingUrl: { type: DataTypes.STRING(500), allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
      items: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      shippedAt: { type: DataTypes.DATE, allowNull: true },
      estimatedDelivery: { type: DataTypes.DATEONLY, allowNull: true },
      deliveredAt: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      customerNotifiedAt: { type: DataTypes.DATE, allowNull: true }, // tracking email sent
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Shipment', tableName: 'shipments' }
  );

  return Shipment;
};
