'use strict';

/** PKR is not used: new orders default to USD (ORDER_CURRENCY can pick another supported currency). */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query("ALTER TABLE orders ALTER COLUMN currency SET DEFAULT 'USD'");
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("ALTER TABLE orders ALTER COLUMN currency SET DEFAULT 'PKR'");
  },
};
