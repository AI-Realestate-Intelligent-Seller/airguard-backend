'use strict';

/**
 * Phase 3 — inquiry inbox.
 *
 * inquiry_inboxes        one inbox per kind of inquiry (product, orders, email …), each with its own team
 * inquiry_inbox_members  the team: new inquiries rotate between active members (round-robin)
 * inquiries              the inquiry itself (INQ-0001), linked to a contact and an assignee
 * inquiry_messages       conversation: customer messages, staff replies, internal notes, system notes
 *
 * Support tickets stay in their own tables; the CRM links them from the Inquiries menu.
 */
const INBOXES = [
  {
    key: 'product',
    name: 'Product & sales',
    description: 'Questions about products, pricing, quotes and demos before someone buys.',
    icon: 'package-search',
    color: 'navy',
    is_public: true,
    sort_order: 0,
  },
  {
    key: 'orders',
    name: 'Orders & deliveries',
    description: 'Order status, shipping, delivery dates, invoices and returns.',
    icon: 'truck',
    color: 'emerald',
    is_public: true,
    sort_order: 1,
  },
  {
    key: 'partnerships',
    name: 'Partnerships & wholesale',
    description: 'Distributors, clinic groups, bulk orders and business proposals.',
    icon: 'handshake',
    color: 'violet',
    is_public: true,
    sort_order: 2,
  },
  {
    key: 'email',
    name: 'Email',
    description: 'Emails sent to the shared inbox, received through the inbound email webhook.',
    icon: 'mail',
    color: 'sky',
    is_public: false,
    sort_order: 3,
  },
  {
    key: 'general',
    name: 'General',
    description: 'Everything else: media, careers, feedback and questions that fit no other inbox.',
    icon: 'messages-square',
    color: 'slate',
    is_public: true,
    sort_order: 4,
  },
];

/** "manage" (inbox settings and teams) is new; the other inquiries actions exist since Phase 1. */
const ROLE_GRANTS = {
  'sales-manager': ['inquiries:create', 'inquiries:manage'],
  'sales-executive': ['inquiries:create'],
  marketing: ['inquiries:read'],
};

const id = (Sequelize) => ({ type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true });
const fk = (Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) => ({
  type: Sequelize.UUID,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete,
});
const now = (Sequelize) => ({ type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') });

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'inquiry_inboxes',
        {
          id: id(Sequelize),
          key: { type: Sequelize.STRING(40), allowNull: false, unique: true },
          name: { type: Sequelize.STRING(80), allowNull: false },
          description: { type: Sequelize.STRING(300), allowNull: true },
          icon: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'inbox' },
          color: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'navy' },
          is_public: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          auto_assign: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          // round-robin pointer; no FK on purpose — a removed user just restarts the rotation
          last_assigned_user_id: { type: Sequelize.UUID, allowNull: true },
          sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );

      await queryInterface.createTable(
        'inquiry_inbox_members',
        {
          inbox_id: { ...fk(Sequelize, 'inquiry_inboxes', { allowNull: false, onDelete: 'CASCADE' }), primaryKey: true },
          user_id: { ...fk(Sequelize, 'users', { allowNull: false, onDelete: 'CASCADE' }), primaryKey: true },
          created_at: now(Sequelize),
        },
        opts
      );

      await queryInterface.createTable(
        'inquiries',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          inbox_id: fk(Sequelize, 'inquiry_inboxes', { allowNull: false, onDelete: 'RESTRICT' }),
          subject: { type: Sequelize.STRING(200), allowNull: false },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          channel: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'new' },
          priority: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'normal' },
          brand: { type: Sequelize.STRING(40), allowNull: true },
          product_name: { type: Sequelize.STRING(150), allowNull: true },
          order_number: { type: Sequelize.STRING(60), allowNull: true },
          assignee_id: fk(Sequelize, 'users'),
          follow_up_at: { type: Sequelize.DATE, allowNull: true },
          first_response_at: { type: Sequelize.DATE, allowNull: true },
          last_message_at: { type: Sequelize.DATE, allowNull: true },
          resolved_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('inquiries', ['inbox_id', 'status'], opts);
      await queryInterface.addIndex('inquiries', ['assignee_id', 'status'], opts);
      await queryInterface.addIndex('inquiries', ['contact_id'], opts);
      await queryInterface.addIndex('inquiries', ['follow_up_at'], opts);

      await queryInterface.createTable(
        'inquiry_messages',
        {
          id: id(Sequelize),
          inquiry_id: fk(Sequelize, 'inquiries', { allowNull: false, onDelete: 'CASCADE' }),
          author_type: { type: Sequelize.STRING(20), allowNull: false },
          author_id: fk(Sequelize, 'users'),
          body: { type: Sequelize.TEXT, allowNull: false },
          is_internal: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          channel: { type: Sequelize.STRING(20), allowNull: true },
          email_message_id: { type: Sequelize.STRING(300), allowNull: true },
          created_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('inquiry_messages', ['inquiry_id', 'created_at'], opts);
      await queryInterface.addIndex('inquiry_messages', ['email_message_id'], opts);

      const stamp = new Date();
      await queryInterface.bulkInsert(
        'inquiry_inboxes',
        INBOXES.map((b) => ({ ...b, auto_assign: true, is_active: true, created_at: stamp, updated_at: stamp })),
        opts
      );

      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles
              SET permissions = permissions || ARRAY(SELECT unnest(CAST(:grants AS text[])) EXCEPT SELECT unnest(permissions)),
                  updated_at = now()
            WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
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
    try {
      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles SET permissions = ARRAY(SELECT unnest(permissions) EXCEPT SELECT unnest(CAST(:grants AS text[]))) WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
        );
      }
      for (const table of ['inquiry_messages', 'inquiries', 'inquiry_inbox_members', 'inquiry_inboxes']) {
        await queryInterface.dropTable(table, { transaction: t });
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
