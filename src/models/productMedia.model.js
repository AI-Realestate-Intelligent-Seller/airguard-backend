const { Model } = require('sequelize');

/** An image of a product. position 0 is the main image; the bytes are in media_files. */
module.exports = (sequelize, DataTypes) => {
  class ProductMedia extends Model {
    static associate(models) {
      ProductMedia.belongsTo(models.Product, { foreignKey: 'productId', as: 'product' });
      ProductMedia.belongsTo(models.MediaFile, { foreignKey: 'mediaId', as: 'file' });
    }
  }

  ProductMedia.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      productId: { type: DataTypes.UUID, allowNull: false },
      mediaId: { type: DataTypes.UUID, allowNull: false },
      altText: { type: DataTypes.STRING(255), allowNull: true },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'ProductMedia', tableName: 'product_media', updatedAt: false }
  );

  ProductMedia.prototype.toJSON = function () {
    const values = { ...this.get() };
    return { ...values, url: `/api/v1/media/${values.mediaId}` };
  };

  return ProductMedia;
};
