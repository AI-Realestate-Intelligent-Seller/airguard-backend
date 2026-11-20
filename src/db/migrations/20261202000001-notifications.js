'use strict';

/**
 * In-app notifications: one row per person per event (assigned to you, new website request for
 * your team, customer replied, deal won, proposal sent…). Recipients follow roles: an event goes to
 * the person it concerns, or to everyone whose role holds the permission for that work.
 *
 * users.notification_prefs: { muted: [category…], toasts: bool, sound: bool, desktop: bool }
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'notifications',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          type: { type: Sequelize.STRING(40), allowNull: false },
          category: { type: Sequelize.STRING(20), allowNull: false },
          title: { type: Sequelize.STRING(200), allowNull: false },
          body: { type: Sequelize.STRING(500), allowNull: true },
          link: { type: Sequelize.STRING(300), allowNull: true },
          entity_type: { type: Sequelize.STRING(40), allowNull: true },
          entity_id: { type: Sequelize.UUID, allowNull: true },
          actor_id: { type: Sequelize.UUID, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
          actor_name: { type: Sequelize.STRING(150), allowNull: true },
          read_at: { type: Sequelize.DATE, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );
      await queryInterface.addIndex('notifications', ['user_id', 'created_at'], opts);
      await queryInterface.sequelize.query(
        'CREATE INDEX notifications_unread ON notifications (user_id) WHERE read_at IS NULL',
        opts
      );
      await queryInterface.addColumn(
        'users',
        'notification_prefs',
        { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
        opts
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('users', 'notification_prefs');
    await queryInterface.dropTable('notifications');
  },
};
