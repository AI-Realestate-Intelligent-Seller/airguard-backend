'use strict';

/**
 * Phase 2 — demo bookings, customer support, newsletter and bookstore.
 *
 * Also adds the shared foundations those modules need:
 *   - organizations + contacts (the full customer screens arrive in Phase 4)
 *   - media_files (uploaded images, stored in Postgres so it works on serverless hosts)
 *
 * Built-in roles get the new permissions appended (existing grants are kept, so any
 * edits made in the CRM survive). A "Marketing & Content" built-in role is added.
 * Permission lists are a snapshot on purpose: migrations must not change when
 * src/config/* changes later.
 */
const ROLE_GRANTS = {
  'operations-manager': ['customers:*', 'demos:*', 'support:*', 'newsletter:*', 'books:*'],
  'sales-manager': ['customers:*', 'demos:*', 'newsletter:read'],
  'sales-executive': [
    'customers:read',
    'customers:create',
    'customers:update',
    'demos:read',
    'demos:create',
    'demos:update',
  ],
  'support-agent': [
    'customers:read',
    'customers:create',
    'customers:update',
    'support:read',
    'support:create',
    'support:update',
    'demos:read',
  ],
  'product-manager': ['books:*', 'newsletter:read'],
  analyst: ['customers:read', 'demos:read', 'support:read', 'newsletter:read', 'books:read'],
};

const MARKETING_ROLE = {
  slug: 'marketing',
  name: 'Marketing & Content',
  color: 'rose',
  description: 'Runs the newsletter and publishes bookstore listings on the website.',
  permissions: ['dashboard:read', 'newsletter:*', 'books:*', 'customers:read', 'products:read'],
};

const id = (Sequelize) => ({ type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true });
const timestamps = (Sequelize) => ({
  created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
  updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
});
const fk = (Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) => ({
  type: Sequelize.UUID,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete,
});

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      /* ---------- shared: organizations, contacts, media ---------- */
      await queryInterface.createTable(
        'organizations',
        {
          id: id(Sequelize),
          name: { type: Sequelize.STRING(200), allowNull: false },
          website: { type: Sequelize.STRING(255), allowNull: true },
          phone: { type: Sequelize.STRING(30), allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX organizations_name_lower ON organizations (lower(name))',
        opts
      );

      await queryInterface.createTable(
        'contacts',
        {
          id: id(Sequelize),
          first_name: { type: Sequelize.STRING(100), allowNull: false },
          last_name: { type: Sequelize.STRING(100), allowNull: true },
          email: { type: Sequelize.STRING(255), allowNull: true, unique: true },
          phone: { type: Sequelize.STRING(30), allowNull: true },
          job_title: { type: Sequelize.STRING(100), allowNull: true },
          organization_id: fk(Sequelize, 'organizations'),
          source: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'manual' },
          notes: { type: Sequelize.TEXT, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('contacts', ['organization_id'], opts);

      await queryInterface.createTable(
        'media_files',
        {
          id: id(Sequelize),
          filename: { type: Sequelize.STRING(255), allowNull: false },
          mime_type: { type: Sequelize.STRING(100), allowNull: false },
          size: { type: Sequelize.INTEGER, allowNull: false },
          data: { type: Sequelize.BLOB, allowNull: false },
          uploaded_by_id: fk(Sequelize, 'users'),
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );

      /* ---------- demo bookings ---------- */
      await queryInterface.createTable(
        'bookings',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          brand: { type: Sequelize.STRING(40), allowNull: false },
          product_name: { type: Sequelize.STRING(150), allowNull: true },
          type: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'virtual' },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'requested' },
          source: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          preferred_date: { type: Sequelize.DATEONLY, allowNull: true },
          preferred_time: { type: Sequelize.STRING(40), allowNull: true },
          scheduled_at: { type: Sequelize.DATE, allowNull: true },
          duration_minutes: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
          location: { type: Sequelize.STRING(500), allowNull: true },
          owner_id: fk(Sequelize, 'users'),
          customer_message: { type: Sequelize.TEXT, allowNull: true },
          notes: { type: Sequelize.TEXT, allowNull: true },
          outcome: { type: Sequelize.TEXT, allowNull: true },
          cancel_reason: { type: Sequelize.STRING(500), allowNull: true },
          completed_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('bookings', ['status', 'scheduled_at'], opts);
      await queryInterface.addIndex('bookings', ['owner_id'], opts);
      await queryInterface.addIndex('bookings', ['contact_id'], opts);

      /* ---------- customer support ---------- */
      await queryInterface.createTable(
        'support_tickets',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          subject: { type: Sequelize.STRING(200), allowNull: false },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          brand: { type: Sequelize.STRING(40), allowNull: true },
          product_name: { type: Sequelize.STRING(150), allowNull: true },
          category: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'question' },
          priority: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'normal' },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'new' },
          channel: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          assignee_id: fk(Sequelize, 'users'),
          first_response_at: { type: Sequelize.DATE, allowNull: true },
          last_message_at: { type: Sequelize.DATE, allowNull: true },
          resolved_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('support_tickets', ['status', 'priority'], opts);
      await queryInterface.addIndex('support_tickets', ['assignee_id'], opts);
      await queryInterface.addIndex('support_tickets', ['contact_id'], opts);

      await queryInterface.createTable(
        'ticket_messages',
        {
          id: id(Sequelize),
          ticket_id: fk(Sequelize, 'support_tickets', { allowNull: false, onDelete: 'CASCADE' }),
          author_type: { type: Sequelize.STRING(20), allowNull: false },
          author_id: fk(Sequelize, 'users'),
          body: { type: Sequelize.TEXT, allowNull: false },
          is_internal: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );
      await queryInterface.addIndex('ticket_messages', ['ticket_id', 'created_at'], opts);

      /* ---------- newsletter ---------- */
      await queryInterface.createTable(
        'newsletter_subscriptions',
        {
          id: id(Sequelize),
          email: { type: Sequelize.STRING(255), allowNull: false, unique: true },
          first_name: { type: Sequelize.STRING(100), allowNull: true },
          contact_id: fk(Sequelize, 'contacts'),
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'subscribed' },
          source: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'manual' },
          subscribed_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
          unsubscribed_at: { type: Sequelize.DATE, allowNull: true },
          unsubscribe_reason: { type: Sequelize.STRING(255), allowNull: true },
          unsubscribe_token: { type: Sequelize.STRING(64), allowNull: false, unique: true },
          consent_ip: { type: Sequelize.STRING(64), allowNull: true },
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('newsletter_subscriptions', ['status'], opts);

      /* ---------- bookstore ---------- */
      await queryInterface.createTable(
        'books',
        {
          id: id(Sequelize),
          slug: { type: Sequelize.STRING(160), allowNull: false, unique: true },
          title: { type: Sequelize.STRING(200), allowNull: false },
          short_title: { type: Sequelize.STRING(80), allowNull: true },
          subtitle: { type: Sequelize.STRING(255), allowNull: true },
          author: { type: Sequelize.STRING(150), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          language: { type: Sequelize.STRING(40), allowNull: true },
          isbn: { type: Sequelize.STRING(20), allowNull: true },
          pages: { type: Sequelize.INTEGER, allowNull: true },
          price: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
          currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'USD' },
          buy_url: { type: Sequelize.STRING(500), allowNull: true },
          cover_id: fk(Sequelize, 'media_files'),
          spine_color: { type: Sequelize.STRING(7), allowNull: true },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'draft' },
          featured: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          published_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          updated_by_id: fk(Sequelize, 'users'),
          ...timestamps(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('books', ['status', 'sort_order'], opts);

      /* ---------- roles ---------- */
      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles
              SET permissions = permissions || ARRAY(SELECT unnest(CAST(:grants AS text[])) EXCEPT SELECT unnest(permissions)),
                  updated_at = now()
            WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
        );
      }
      const [existing] = await queryInterface.sequelize.query('SELECT 1 FROM roles WHERE slug = :slug', {
        replacements: { slug: MARKETING_ROLE.slug },
        transaction: t,
      });
      if (!existing.length) {
        const now = new Date();
        await queryInterface.bulkInsert(
          'roles',
          [{ ...MARKETING_ROLE, is_system: true, created_at: now, updated_at: now }],
          opts
        );
      }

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
      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles SET permissions = ARRAY(SELECT unnest(permissions) EXCEPT SELECT unnest(CAST(:grants AS text[]))) WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
        );
      }
      await queryInterface.sequelize.query(
        `UPDATE users SET role_id = (SELECT id FROM roles WHERE slug = 'analyst')
          WHERE role_id = (SELECT id FROM roles WHERE slug = :slug)`,
        { replacements: { slug: MARKETING_ROLE.slug }, transaction: t }
      );
      await queryInterface.bulkDelete('roles', { slug: MARKETING_ROLE.slug }, opts);

      for (const table of [
        'books',
        'newsletter_subscriptions',
        'ticket_messages',
        'support_tickets',
        'bookings',
        'media_files',
        'contacts',
        'organizations',
      ]) {
        await queryInterface.dropTable(table, opts);
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
