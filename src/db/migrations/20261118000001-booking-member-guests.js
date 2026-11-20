'use strict';

/**
 * Demo members invited by email: AirGuard team members without a CRM account join from
 * outside the CRM (they only get the meeting emails). A member row is now exactly one of
 * contact_id / user_id / guest_email.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.addColumn(
        'booking_members',
        'guest_email',
        { type: Sequelize.STRING(254), allowNull: true },
        opts
      );
      await queryInterface.addColumn(
        'booking_members',
        'guest_name',
        { type: Sequelize.STRING(120), allowNull: true },
        opts
      );
      await queryInterface.sequelize.query('ALTER TABLE booking_members DROP CONSTRAINT booking_members_one_person', opts);
      await queryInterface.sequelize.query(
        'ALTER TABLE booking_members ADD CONSTRAINT booking_members_one_person CHECK (num_nonnulls(contact_id, user_id, guest_email) = 1)',
        opts
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX booking_members_guest ON booking_members (booking_id, lower(guest_email)) WHERE guest_email IS NOT NULL',
        opts
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.sequelize.query('DELETE FROM booking_members WHERE guest_email IS NOT NULL', opts);
      await queryInterface.sequelize.query('DROP INDEX IF EXISTS booking_members_guest', opts);
      await queryInterface.sequelize.query('ALTER TABLE booking_members DROP CONSTRAINT booking_members_one_person', opts);
      await queryInterface.sequelize.query(
        'ALTER TABLE booking_members ADD CONSTRAINT booking_members_one_person CHECK ((contact_id IS NULL) <> (user_id IS NULL))',
        opts
      );
      await queryInterface.removeColumn('booking_members', 'guest_name', opts);
      await queryInterface.removeColumn('booking_members', 'guest_email', opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
