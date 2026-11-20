const { Model } = require('sequelize');

/** A product family: AirGuard, King Hydrogen or Arcane Herb (rows come from the catalog migration). */
module.exports = (sequelize, DataTypes) => {
  class Brand extends Model {
    static associate(models) {
      Brand.hasMany(models.Product, { foreignKey: 'brandId', as: 'products' });
      Brand.belongsTo(models.MediaFile, { foreignKey: 'logoId', as: 'logo' });
    }
  }

  Brand.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      slug: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(80), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      websiteUrl: { type: DataTypes.STRING(500), allowNull: true },
      accentColor: { type: DataTypes.STRING(7), allowNull: true },
      logoId: { type: DataTypes.UUID, allowNull: true },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'Brand', tableName: 'brands' }
  );

  Brand.prototype.toJSON = function () {
    const values = { ...this.get() };
    return { ...values, logoUrl: values.logoId ? `/api/v1/media/${values.logoId}` : null };
  };

  return Brand;
};
