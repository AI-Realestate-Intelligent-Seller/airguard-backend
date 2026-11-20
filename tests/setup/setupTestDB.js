const { sequelize } = require('../../src/models');

/** Wipe mutable data between tests; built-in roles (from the migration) stay. */
const setupTestDB = () => {
  beforeEach(async () => {
    await sequelize.query(
      'TRUNCATE activity_logs, notifications, proposal_files, proposals, deal_contacts, lead_contacts, deal_items, deals, leads, shipments, order_items, orders, product_media, products, inquiry_messages, inquiries, inquiry_inbox_members, ticket_messages, support_tickets, bookings, newsletter_subscriptions, books, media_files, contacts, organizations, tokens, users RESTART IDENTITY CASCADE'
    );
    await sequelize.query('DELETE FROM roles WHERE is_system = false');
    // brands are seeded by the catalog migration (truncating media_files cascades to them): keep the three
    await sequelize.query(
      `INSERT INTO brands (slug, name, sort_order) VALUES ('airguard', 'AirGuard', 0), ('king-hydrogen', 'King Hydrogen', 1), ('arcane-herb', 'Arcane Herb', 2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = NULL, logo_id = NULL, website_url = NULL, accent_color = NULL`
    );
    // inboxes are seeded by the migration: keep those, reset their settings, drop test-made ones
    await sequelize.query(
      "DELETE FROM inquiry_inboxes WHERE key NOT IN ('product', 'orders', 'partnerships', 'email', 'general')"
    );
    await sequelize.query(
      "UPDATE inquiry_inboxes SET is_active = true, auto_assign = true, creates_deals = key IN ('product', 'partnerships'), last_assigned_user_id = NULL"
    );
  });

  afterAll(async () => {
    await sequelize.close();
  });
};

module.exports = setupTestDB;
