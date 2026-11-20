const { Model } = require('sequelize');

/** One line of an order. product_id links to the catalog; name/SKU/price are a snapshot at order time. */
module.exports = (sequelize, DataTypes) => {
  class OrderItem extends Model {
    static associate(models) {
      OrderItem.belongsTo(models.Order, { foreignKey: 'orderId', as: 'order' });
      OrderItem.belongsTo(models.Product, { foreignKey: 'productId', as: 'product', constraints: false });
    }
  }

  // a fresh object per column: Sequelize mutates attribute definitions
  const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
  OrderItem.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      orderId: { type: DataTypes.UUID, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      productId: { type: DataTypes.UUID, allowNull: true },
      brand: { type: DataTypes.STRING(40), allowNull: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      sku: { type: DataTypes.STRING(80), allowNull: true },
      quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      unitPrice: money(),
      discount: money(),
      lineTotal: money(),
    },
    { sequelize, modelName: 'OrderItem', tableName: 'order_items', updatedAt: false }
  );

  OrderItem.prototype.toJSON = function () {
    const v = { ...this.get() };
    ['unitPrice', 'discount', 'lineTotal'].forEach((k) => {
      if (v[k] != null) v[k] = Number(v[k]);
    });
    return v;
  };

  return OrderItem;
};
