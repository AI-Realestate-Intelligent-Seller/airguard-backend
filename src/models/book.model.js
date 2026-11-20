const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class Book extends Model {
    static associate(models) {
      Book.belongsTo(models.MediaFile, { foreignKey: 'coverId', as: 'cover' });
      Book.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Book.belongsTo(models.User, { foreignKey: 'updatedById', as: 'updatedBy' });
    }
  }

  Book.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      slug: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      title: { type: DataTypes.STRING(200), allowNull: false },
      shortTitle: { type: DataTypes.STRING(80), allowNull: true },
      subtitle: { type: DataTypes.STRING(255), allowNull: true },
      author: { type: DataTypes.STRING(150), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      language: { type: DataTypes.STRING(40), allowNull: true },
      isbn: { type: DataTypes.STRING(20), allowNull: true },
      pages: { type: DataTypes.INTEGER, allowNull: true },
      // DECIMAL comes back from pg as a string; expose a number
      price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        get() {
          const v = this.getDataValue('price');
          return v === null || v === undefined ? null : Number(v);
        },
      },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'USD' },
      buyUrl: { type: DataTypes.STRING(500), allowNull: true },
      coverId: { type: DataTypes.UUID, allowNull: true },
      spineColor: { type: DataTypes.STRING(7), allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
      featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      publishedAt: { type: DataTypes.DATE, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
      updatedById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Book', tableName: 'books' }
  );

  paginate(Book);

  Book.prototype.toJSON = function () {
    const values = this.get();
    return { ...values, price: this.price, coverUrl: values.coverId ? `/api/v1/media/${values.coverId}` : null };
  };

  return Book;
};
