'use strict';

/**
 * Email participants on inquiry messages:
 *   email_from  who actually sent a received email (can differ from the inquiry's customer, e.g. someone in Cc)
 *   email_cc    Cc on a sent reply, or the Cc of a received email (reply-all keeps them in the loop)
 *   email_bcc   Bcc on a sent reply (staff-only)
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn(
        'inquiry_messages',
        'email_from',
        { type: Sequelize.STRING(254), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'inquiry_messages',
        'email_cc',
        { type: Sequelize.ARRAY(Sequelize.STRING(254)), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'inquiry_messages',
        'email_bcc',
        { type: Sequelize.ARRAY(Sequelize.STRING(254)), allowNull: true },
        { transaction: t }
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
  async down(queryInterface) {
    for (const column of ['email_bcc', 'email_cc', 'email_from'])
      await queryInterface.removeColumn('inquiry_messages', column);
  },
};
