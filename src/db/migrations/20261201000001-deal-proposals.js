'use strict';

/**
 * Proposals on deals: an email to the deal's customers with a message, optionally the deal's
 * products and prices, and attached files. Sent now or at a scheduled time (a timer on a
 * long-running server, or a cron calling /public/proposals/send-due).
 *
 * proposals       PROP-0001: subject, message, recipients, status draft | scheduled | sending | sent | failed
 * proposal_files  attachments, bytes kept in Postgres (private: proposals carry prices); deal_id so
 *                 a file can be uploaded before its proposal is saved
 */
const fk = (Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) => ({
  type: Sequelize.UUID,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete,
});
const id = (Sequelize) => ({ type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true });
const now = (Sequelize) => ({ type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') });

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'proposals',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          deal_id: fk(Sequelize, 'deals', { allowNull: false, onDelete: 'CASCADE' }),
          subject: { type: Sequelize.STRING(200), allowNull: false },
          message: { type: Sequelize.TEXT, allowNull: false },
          recipient_ids: { type: Sequelize.ARRAY(Sequelize.UUID), allowNull: false, defaultValue: [] },
          cc: { type: Sequelize.ARRAY(Sequelize.TEXT), allowNull: false, defaultValue: [] },
          include_products: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'draft' },
          scheduled_at: { type: Sequelize.DATE, allowNull: true },
          sent_at: { type: Sequelize.DATE, allowNull: true },
          sent_to: { type: Sequelize.ARRAY(Sequelize.TEXT), allowNull: true },
          error: { type: Sequelize.STRING(500), allowNull: true },
          sender_id: fk(Sequelize, 'users'), // who sends it: their name signs it and replies go to them
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('proposals', ['deal_id', 'created_at'], opts);
      await queryInterface.addIndex('proposals', ['status', 'scheduled_at'], opts);

      await queryInterface.createTable(
        'proposal_files',
        {
          id: id(Sequelize),
          deal_id: fk(Sequelize, 'deals', { allowNull: false, onDelete: 'CASCADE' }),
          proposal_id: fk(Sequelize, 'proposals', { onDelete: 'CASCADE' }),
          filename: { type: Sequelize.STRING(255), allowNull: false },
          mime_type: { type: Sequelize.STRING(150), allowNull: false },
          size: { type: Sequelize.INTEGER, allowNull: false },
          data: { type: Sequelize.BLOB, allowNull: false },
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          uploaded_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('proposal_files', ['proposal_id'], opts);
      await queryInterface.addIndex('proposal_files', ['deal_id'], opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('proposal_files');
    await queryInterface.dropTable('proposals');
  },
};
