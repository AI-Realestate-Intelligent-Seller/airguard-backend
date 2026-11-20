const { Model } = require('sequelize');
const { paginate } = require('./plugins');

/** News / guide / blog post for the public website. `content` is Markdown. */
module.exports = (sequelize, DataTypes) => {
  class Article extends Model {
    static associate(models) {
      Article.belongsTo(models.MediaFile, { foreignKey: 'coverId', as: 'cover' });
      Article.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Article.belongsTo(models.User, { foreignKey: 'updatedById', as: 'updatedBy' });
    }

    /** published with a future date → waiting to go live */
    get isScheduled() {
      return this.status === 'published' && !!this.publishedAt && new Date(this.publishedAt) > new Date();
    }
  }

  Article.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      slug: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      title: { type: DataTypes.STRING(200), allowNull: false },
      excerpt: { type: DataTypes.STRING(500), allowNull: true },
      content: { type: DataTypes.TEXT, allowNull: true },
      coverId: { type: DataTypes.UUID, allowNull: true },
      coverAlt: { type: DataTypes.STRING(200), allowNull: true },
      category: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'news' },
      tags: { type: DataTypes.ARRAY(DataTypes.STRING(40)), allowNull: false, defaultValue: [] },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
      publishedAt: { type: DataTypes.DATE, allowNull: true },
      seoTitle: { type: DataTypes.STRING(70), allowNull: true },
      seoDescription: { type: DataTypes.STRING(160), allowNull: true },
      wordCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      readingMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdById: { type: DataTypes.UUID, allowNull: true },
      updatedById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Article', tableName: 'articles' }
  );

  paginate(Article);

  Article.prototype.toJSON = function () {
    const values = this.get();
    return { ...values, scheduled: this.isScheduled, coverUrl: values.coverId ? `/api/v1/media/${values.coverId}` : null };
  };

  return Article;
};
