'use strict';

const bcrypt = require('bcryptjs');

/**
 * Optional demo team for local testing: `npm run db:seed:demo` (undo: `npm run db:seed:demo:undo`).
 * Every demo account uses the password Demo@12345 and an @demo.airguard.local email.
 */
const PEOPLE = [
  ['Hira', 'Qureshi', 'operations-manager', 'Head of Operations', 'Operations'],
  ['Bilal', 'Ahmed', 'sales-manager', 'Sales Lead', 'Sales'],
  ['Sara', 'Khan', 'sales-executive', 'Account Executive', 'Sales'],
  ['Usman', 'Tariq', 'sales-executive', 'Account Executive', 'Sales'],
  ['Ayesha', 'Malik', 'sales-executive', 'Business Developer', 'Sales'],
  ['Zain', 'Raza', 'support-agent', 'Support Specialist', 'Customer Support'],
  ['Mariam', 'Iqbal', 'support-agent', 'Support Specialist', 'Customer Support'],
  ['Omar', 'Farooq', 'product-manager', 'Product Manager', 'Product'],
  ['Fatima', 'Shah', 'analyst', 'Business Analyst', 'Finance'],
  ['Hamza', 'Sheikh', 'support-agent', 'Support Lead', 'Customer Support', false],
  ['Noor', 'Hassan', 'sales-executive', 'Sales Intern', 'Sales', false],
];

module.exports = {
  async up(queryInterface) {
    const [roles] = await queryInterface.sequelize.query('SELECT id, slug FROM roles');
    const roleId = Object.fromEntries(roles.map((r) => [r.slug, r.id]));
    const password = await bcrypt.hash('Demo@12345', 10);
    const now = Date.now();

    const rows = PEOPLE.map(([firstName, lastName, slug, jobTitle, department, active = true], i) => ({
      first_name: firstName,
      last_name: lastName,
      email: `${firstName}.${lastName}@demo.airguard.local`.toLowerCase(),
      password,
      role_id: roleId[slug],
      job_title: jobTitle,
      department,
      phone: `+92 300 ${String(1000000 + i * 7919).slice(0, 7)}`,
      is_active: active,
      created_at: new Date(now - (i + 1) * 3 * 86400000),
      updated_at: new Date(now - (i + 1) * 86400000),
    }));

    const [existing] = await queryInterface.sequelize.query(
      "SELECT email FROM users WHERE email LIKE '%@demo.airguard.local'"
    );
    const taken = new Set(existing.map((e) => e.email));
    const fresh = rows.filter((r) => !taken.has(r.email));
    if (fresh.length) await queryInterface.bulkInsert('users', fresh);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DELETE FROM users WHERE email LIKE '%@demo.airguard.local'");
  },
};
