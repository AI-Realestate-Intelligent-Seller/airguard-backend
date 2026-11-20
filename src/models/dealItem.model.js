const { Model } = require('sequelize');

/** A product on a deal. product_id links to the catalog; name/SKU/price are what was offered. */
module.exports = (sequelize, DataTypes) => {
  class DealItem extends Model {
    static associate(models) {
      DealItem.belongsTo(models.Deal, { foreignKey: 'dealId', as: 'deal' });
      DealItem.belongsTo(models.Product, { foreignKey: 'productId', as: 'product' });
    }
  }

  const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
  DealItem.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      dealId: { type: DataTypes.UUID, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      productId: { type: DataTypes.UUID, allowNull: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      sku: { type: DataTypes.STRING(80), allowNull: true },
      quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      unitPrice: money(),
      lineTotal: money(),
    },
    { sequelize, modelName: 'DealItem', tableName: 'deal_items', updatedAt: false }
  );

  DealItem.prototype.toJSON = function () {
    const v = { ...this.get() };
    v.unitPrice = Number(v.unitPrice || 0);
    v.lineTotal = Number(v.lineTotal || 0);
    return v;
  };

  return DealItem;
};
