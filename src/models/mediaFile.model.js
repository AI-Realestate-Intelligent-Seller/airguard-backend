const { Model } = require('sequelize');

/**
 * Uploaded image. Bytes live either in the Supabase Storage bucket (`storageKey`) or,
 * for rows written before that move and in tests, in `data` — exactly one is set.
 * `data` is excluded from default queries — select it explicitly.
 */
module.exports = (sequelize, DataTypes) => {
  class MediaFile extends Model {}

  MediaFile.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      filename: { type: DataTypes.STRING(255), allowNull: false },
      mimeType: { type: DataTypes.STRING(100), allowNull: false },
      size: { type: DataTypes.INTEGER, allowNull: false },
      storageKey: { type: DataTypes.STRING(255), allowNull: true },
      data: { type: DataTypes.BLOB, allowNull: true },
      uploadedById: { type: DataTypes.UUID, allowNull: true },
    },
    {
      sequelize,
      modelName: 'MediaFile',
      tableName: 'media_files',
      updatedAt: false,
      defaultScope: { attributes: { exclude: ['data'] } },
    }
  );

  MediaFile.prototype.toJSON = function () {
    const { data, ...rest } = this.get();
    return { ...rest, url: `/api/v1/media/${this.id}` };
  };

  return MediaFile;
};
