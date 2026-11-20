'use strict';

/**
 * Uploaded images move to the Supabase Storage bucket: a row now points at an object
 * (`storage_key`) instead of carrying the bytes. `data` becomes nullable so rows written
 * before this keep working — the media controller serves whichever one is set.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.addColumn('media_files', 'storage_key', { type: Sequelize.STRING(255), allowNull: true }, opts);
      await queryInterface.changeColumn('media_files', 'data', { type: Sequelize.BLOB, allowNull: true }, opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      // bucket-backed rows have no bytes to put back, so they cannot satisfy NOT NULL
      await queryInterface.sequelize.query('DELETE FROM media_files WHERE data IS NULL', opts);
      await queryInterface.changeColumn('media_files', 'data', { type: Sequelize.BLOB, allowNull: false }, opts);
      await queryInterface.removeColumn('media_files', 'storage_key', opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
