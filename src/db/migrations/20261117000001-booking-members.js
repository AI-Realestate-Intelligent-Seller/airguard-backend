'use strict';

/**
 * Demo bookings: several members per meeting — customer contacts and AirGuard staff.
 * Exactly one of contact_id / user_id is set per row. bookings.contact_id stays as the
 * main customer (the first customer member) for search, lists and the website flow.
 * Existing bookings get their customer copied in as the first member.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    const ref = (table) => ({
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: table, key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    });
    try {
      await queryInterface.createTable(
        'booking_members',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          booking_id: { ...ref('bookings'), allowNull: false },
          contact_id: ref('contacts'),
          user_id: ref('users'),
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );
      await queryInterface.sequelize.query(
        `ALTER TABLE booking_members ADD CONSTRAINT booking_members_one_person CHECK ((contact_id IS NULL) <> (user_id IS NULL))`,
        opts
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX booking_members_contact ON booking_members (booking_id, contact_id) WHERE contact_id IS NOT NULL',
        opts
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX booking_members_user ON booking_members (booking_id, user_id) WHERE user_id IS NOT NULL',
        opts
      );
      await queryInterface.addIndex('booking_members', ['contact_id'], opts);
      await queryInterface.addIndex('booking_members', ['user_id'], opts);
      await queryInterface.sequelize.query(
        'INSERT INTO booking_members (booking_id, contact_id, position) SELECT id, contact_id, 0 FROM bookings',
        opts
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('booking_members');
  },
};
