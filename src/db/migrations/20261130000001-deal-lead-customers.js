'use strict';

/**
 * Several customers on one deal or lead (e.g. partners at the same practice asking together).
 * deals.contact_id / leads.contact_id stay as the main contact (position 0 here); the full,
 * ordered list lives in deal_contacts / lead_contacts. Existing rows are backfilled.
 */
const table = (Sequelize, owner) => ({
  id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
  [`${owner}_id`]: {
    type: Sequelize.UUID,
    allowNull: false,
    references: { model: `${owner}s`, key: 'id' },
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  },
  contact_id: {
    type: Sequelize.UUID,
    allowNull: false,
    references: { model: 'contacts', key: 'id' },
    onUpdate: 'CASCADE',
    onDelete: 'RESTRICT',
  },
  position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
  created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
});

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      for (const owner of ['deal', 'lead']) {
        await queryInterface.createTable(`${owner}_contacts`, table(Sequelize, owner), opts);
        await queryInterface.addIndex(`${owner}_contacts`, [`${owner}_id`, 'contact_id'], { ...opts, unique: true });
        await queryInterface.addIndex(`${owner}_contacts`, ['contact_id'], opts);
        await queryInterface.sequelize.query(
          `INSERT INTO ${owner}_contacts (${owner}_id, contact_id, position) SELECT id, contact_id, 0 FROM ${owner}s`,
          opts
        );
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('lead_contacts');
    await queryInterface.dropTable('deal_contacts');
  },
};
