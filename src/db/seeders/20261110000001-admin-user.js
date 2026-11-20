'use strict';

const bcrypt = require('bcryptjs');
const config = require('../../config/config');

/** Creates the first Super Admin (credentials from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD). */
module.exports = {
  async up(queryInterface) {
    const email = config.seed.adminEmail.toLowerCase();
    const [existing] = await queryInterface.sequelize.query('SELECT id FROM users WHERE email = :email', {
      replacements: { email },
    });
    if (existing.length) return;

    const [[role]] = await queryInterface.sequelize.query("SELECT id FROM roles WHERE slug = 'super-admin'");
    await queryInterface.bulkInsert('users', [
      {
        first_name: 'System',
        last_name: 'Admin',
        email,
        password: await bcrypt.hash(config.seed.adminPassword, 10),
        role_id: role.id,
        job_title: 'Administrator',
        department: 'Management',
        is_active: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('users', { email: config.seed.adminEmail.toLowerCase() });
  },
};
