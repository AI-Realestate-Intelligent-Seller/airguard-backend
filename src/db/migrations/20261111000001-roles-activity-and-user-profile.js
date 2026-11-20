'use strict';

/**
 * - roles table (dynamic RBAC) + the built-in system roles
 * - users.role (enum) → users.role_id (FK), existing users are mapped:
 *     admin → super-admin, manager → operations-manager, agent → sales-executive
 * - users: job_title, department, created_by_id, last_active_at
 * - activity_logs table (audit trail)
 *
 * Role permissions are a snapshot here on purpose: migrations must not change
 * when src/config/* changes later.
 */
const SYSTEM_ROLES = [
  {
    slug: 'super-admin',
    name: 'Super Admin',
    color: 'coral',
    description: 'Full access to every module, setting and team member. Reserved for owners.',
    permissions: ['*'],
  },
  {
    slug: 'operations-manager',
    name: 'Operations Manager',
    color: 'navy',
    description: 'Runs day-to-day operations across inquiries, sales and products, and onboards team members.',
    permissions: [
      'dashboard:read',
      'inquiries:*',
      'sales:*',
      'products:*',
      'users:read',
      'users:create',
      'users:update',
      'roles:read',
      'activity:read',
    ],
  },
  {
    slug: 'sales-manager',
    name: 'Sales Manager',
    color: 'emerald',
    description: 'Leads the sales team: owns the pipeline, approves deals and assigns inquiries.',
    permissions: [
      'dashboard:read',
      'sales:*',
      'inquiries:read',
      'inquiries:update',
      'inquiries:assign',
      'products:read',
      'users:read',
      'activity:read',
    ],
  },
  {
    slug: 'sales-executive',
    name: 'Sales Executive',
    color: 'sky',
    description: 'Works the leads and deals assigned to them and follows up on inquiries.',
    permissions: [
      'dashboard:read',
      'sales:read',
      'sales:create',
      'sales:update',
      'inquiries:read',
      'inquiries:update',
      'products:read',
    ],
  },
  {
    slug: 'support-agent',
    name: 'Customer Support',
    color: 'violet',
    description: 'Handles incoming customer inquiries, service requests and follow-ups.',
    permissions: ['dashboard:read', 'inquiries:read', 'inquiries:create', 'inquiries:update', 'products:read'],
  },
  {
    slug: 'product-manager',
    name: 'Product Manager',
    color: 'amber',
    description: 'Maintains the product catalogue, pricing and stock levels.',
    permissions: ['dashboard:read', 'products:*', 'inquiries:read', 'sales:read'],
  },
  {
    slug: 'analyst',
    name: 'Analyst',
    color: 'slate',
    description: 'Read-only access to inquiries, sales, products and the audit trail for reporting.',
    permissions: ['dashboard:read', 'inquiries:read', 'sales:read', 'products:read', 'activity:read'],
  },
];

const LEGACY_ROLE_MAP = { admin: 'super-admin', manager: 'operations-manager', agent: 'sales-executive' };

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      // 1. roles
      await queryInterface.createTable(
        'roles',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          name: { type: Sequelize.STRING(60), allowNull: false },
          slug: { type: Sequelize.STRING(80), allowNull: false, unique: true },
          description: { type: Sequelize.STRING(255), allowNull: true },
          color: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'slate' },
          permissions: { type: Sequelize.ARRAY(Sequelize.TEXT), allowNull: false, defaultValue: [] },
          is_system: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        { transaction: t }
      );
      const now = new Date();
      await queryInterface.bulkInsert(
        'roles',
        SYSTEM_ROLES.map((r) => ({ ...r, is_system: true, created_at: now, updated_at: now })),
        { transaction: t }
      );

      // 2. users.role enum → users.role_id
      await queryInterface.addColumn(
        'users',
        'role_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'roles', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        { transaction: t }
      );
      for (const [legacy, slug] of Object.entries(LEGACY_ROLE_MAP)) {
        await queryInterface.sequelize.query(
          `UPDATE users SET role_id = (SELECT id FROM roles WHERE slug = :slug) WHERE role::text = :legacy`,
          { replacements: { slug, legacy }, transaction: t }
        );
      }
      await queryInterface.sequelize.query(
        `UPDATE users SET role_id = (SELECT id FROM roles WHERE slug = 'sales-executive') WHERE role_id IS NULL`,
        { transaction: t }
      );
      await queryInterface.changeColumn('users', 'role_id', { type: Sequelize.UUID, allowNull: false }, { transaction: t });
      await queryInterface.removeColumn('users', 'role', { transaction: t });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_users_role";', { transaction: t });
      await queryInterface.addIndex('users', ['role_id'], { transaction: t });

      // 3. profile + bookkeeping columns
      await queryInterface.addColumn(
        'users',
        'job_title',
        { type: Sequelize.STRING(100), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'users',
        'department',
        { type: Sequelize.STRING(100), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'users',
        'created_by_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'users',
        'last_active_at',
        { type: Sequelize.DATE, allowNull: true },
        { transaction: t }
      );

      // 4. activity log
      await queryInterface.createTable(
        'activity_logs',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          actor_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          actor_name: { type: Sequelize.STRING(255), allowNull: true },
          action: { type: Sequelize.STRING(60), allowNull: false },
          entity_type: { type: Sequelize.STRING(40), allowNull: true },
          entity_id: { type: Sequelize.UUID, allowNull: true },
          entity_label: { type: Sequelize.STRING(255), allowNull: true },
          description: { type: Sequelize.STRING(500), allowNull: false },
          metadata: { type: Sequelize.JSONB, allowNull: true },
          ip: { type: Sequelize.STRING(64), allowNull: true },
          user_agent: { type: Sequelize.STRING(500), allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        { transaction: t }
      );
      await queryInterface.addIndex('activity_logs', ['actor_id', 'created_at'], { transaction: t });
      await queryInterface.addIndex('activity_logs', ['entity_type', 'entity_id', 'created_at'], { transaction: t });
      await queryInterface.addIndex('activity_logs', ['created_at'], { transaction: t });

      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.dropTable('activity_logs', { transaction: t });
      await queryInterface.removeColumn('users', 'last_active_at', { transaction: t });
      await queryInterface.removeColumn('users', 'created_by_id', { transaction: t });
      await queryInterface.removeColumn('users', 'department', { transaction: t });
      await queryInterface.removeColumn('users', 'job_title', { transaction: t });

      await queryInterface.addColumn(
        'users',
        'role',
        { type: Sequelize.ENUM('admin', 'manager', 'agent'), allowNull: false, defaultValue: 'agent' },
        { transaction: t }
      );
      await queryInterface.sequelize.query(
        `UPDATE users u SET role = CASE r.slug WHEN 'super-admin' THEN 'admin'::enum_users_role
                                               WHEN 'operations-manager' THEN 'manager'::enum_users_role
                                               ELSE 'agent'::enum_users_role END
         FROM roles r WHERE r.id = u.role_id`,
        { transaction: t }
      );
      await queryInterface.removeColumn('users', 'role_id', { transaction: t });
      await queryInterface.dropTable('roles', { transaction: t });
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
