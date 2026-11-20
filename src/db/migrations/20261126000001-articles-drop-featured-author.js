'use strict';

/**
 * Articles lose their "Publishing" fields: the featured flag and the per-article author.
 * Featuring is gone from the CRM and the public feed; createdBy/updatedBy still record who wrote it.
 */
const fk = (Sequelize) => ({
  type: Sequelize.UUID,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});

module.exports = {
  async up(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.removeIndex('articles', ['featured'], opts);
      await queryInterface.removeIndex('articles', ['author_id'], opts);
      await queryInterface.removeColumn('articles', 'featured', opts);
      await queryInterface.removeColumn('articles', 'author_id', opts);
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
      await queryInterface.addColumn(
        'articles',
        'featured',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        opts
      );
      await queryInterface.addColumn('articles', 'author_id', fk(Sequelize), opts);
      await queryInterface.addIndex('articles', ['featured'], opts);
      await queryInterface.addIndex('articles', ['author_id'], opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
