const { Model } = require('sequelize');
const { paginate } = require('./plugins');

/**
 * One catalog SKU. The columns follow the Phase 1 Portfolio SKU Map (SKU / code, name, type,
 * current role, price, commercial positioning, primary source) plus the website content.
 * features: [{ label }]; specs: [{ label, value }] — both in display order.
 */
module.exports = (sequelize, DataTypes) => {
  class Product extends Model {
    static associate(models) {
      Product.belongsTo(models.Brand, { foreignKey: 'brandId', as: 'brand' });
      Product.hasMany(models.ProductMedia, { foreignKey: 'productId', as: 'images' });
      Product.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Product.belongsTo(models.User, { foreignKey: 'updatedById', as: 'updatedBy' });
    }
  }

  Product.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      brandId: { type: DataTypes.UUID, allowNull: false },
      sku: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      slug: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      productType: { type: DataTypes.STRING(40), allowNull: false },
      role: { type: DataTypes.STRING(120), allowNull: true },
      summary: { type: DataTypes.TEXT, allowNull: true },
      positioning: { type: DataTypes.TEXT, allowNull: true },
      description: { type: DataTypes.TEXT, allowNull: true },
      bestFor: { type: DataTypes.TEXT, allowNull: true },
      features: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      specs: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      // DECIMAL comes back from pg as a string; expose a number (null = price on request)
      price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        get() {
          const v = this.getDataValue('price');
          return v === null || v === undefined ? null : Number(v);
        },
      },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'USD' },
      sourceUrl: { type: DataTypes.STRING(500), allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
      featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      publishedAt: { type: DataTypes.DATE, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
      updatedById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Product', tableName: 'products' }
  );

  paginate(Product);

  Product.prototype.toJSON = function () {
    const values = { ...this.get() };
    const images = Array.isArray(values.images) ? [...values.images].sort((a, b) => a.position - b.position) : undefined;
    return {
      ...values,
      price: this.price,
      ...(images && { images }),
      // the first image is the main one (cards, order pickers, the website's listing)
      imageUrl: images?.length ? `/api/v1/media/${images[0].mediaId}` : undefined,
    };
  };

  return Product;
};
