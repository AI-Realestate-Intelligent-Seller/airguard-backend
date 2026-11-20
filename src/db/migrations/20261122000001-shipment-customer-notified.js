'use strict';

/** When the customer was emailed this shipment's tracking (sent once per shipment). */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('shipments', 'customer_notified_at', { type: Sequelize.DATE, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('shipments', 'customer_notified_at');
  },
};
