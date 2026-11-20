'use strict';

/**
 * Phase 4: sales pipeline + marketing leads.
 *
 * deals       one sales opportunity (DEAL-0001): customer, brand, stage, value, owner, next step,
 *             links to the inquiry / demo / order / lead it came from or led to
 * deal_items  products on a deal (from the catalog or typed), value = sum of the lines
 * leads       marketing contacts not yet qualified (LEAD-0001); "send to sales" turns one into a deal
 *
 * inquiry_inboxes.creates_deals: website inquiries in that inbox open a deal automatically
 * (on for "Product & sales" and "Partnerships & wholesale").
 *
 * Permissions: sales:approve becomes sales:assign (see every deal + reassign); new "leads" module.
 */
const ROLE_GRANTS = {
  'operations-manager': ['leads:*'],
  'sales-manager': ['leads:read'],
  marketing: ['leads:*'],
};
const DEAL_INBOXES = ['product', 'partnerships'];

const id = (Sequelize) => ({ type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true });
const fk = (Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) => ({
  type: Sequelize.UUID,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete,
});
const now = (Sequelize) => ({ type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') });
const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

const grant = async (queryInterface, transaction, revoke = false) => {
  for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
    await queryInterface.sequelize.query(
      revoke
        ? `UPDATE roles SET permissions = ARRAY(SELECT unnest(permissions) EXCEPT SELECT unnest(CAST(:grants AS text[]))), updated_at = now() WHERE slug = :slug`
        : `UPDATE roles
              SET permissions = permissions || ARRAY(SELECT unnest(CAST(:grants AS text[])) EXCEPT SELECT unnest(permissions)),
                  updated_at = now()
            WHERE slug = :slug`,
      { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction }
    );
  }
};

const renamePermission = (queryInterface, transaction, from, to) =>
  queryInterface.sequelize.query(
    `UPDATE roles SET permissions = array_replace(permissions, :from, :to), updated_at = now() WHERE :from = ANY(permissions)`,
    { replacements: { from, to }, transaction }
  );

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'leads',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          brand: { type: Sequelize.STRING(40), allowNull: true },
          interest: { type: Sequelize.STRING(200), allowNull: true },
          source: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'new' },
          owner_id: fk(Sequelize, 'users'),
          notes: { type: Sequelize.TEXT, allowNull: true },
          disqualified_reason: { type: Sequelize.STRING(300), allowNull: true },
          last_contacted_at: { type: Sequelize.DATE, allowNull: true },
          converted_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('leads', ['status', 'created_at'], opts);
      await queryInterface.addIndex('leads', ['contact_id'], opts);
      await queryInterface.addIndex('leads', ['owner_id'], opts);

      await queryInterface.createTable(
        'deals',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          title: { type: Sequelize.STRING(200), allowNull: false },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          brand: { type: Sequelize.STRING(40), allowNull: true }, // a website inquiry may not say
          stage: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'new' },
          value: money(Sequelize),
          currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'USD' },
          expected_close_date: { type: Sequelize.DATEONLY, allowNull: true },
          source: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          owner_id: fk(Sequelize, 'users'),
          assigned_at: { type: Sequelize.DATE, allowNull: true },
          next_step: { type: Sequelize.STRING(200), allowNull: true },
          next_step_at: { type: Sequelize.DATE, allowNull: true },
          lost_reason: { type: Sequelize.STRING(30), allowNull: true },
          lost_note: { type: Sequelize.STRING(500), allowNull: true },
          won_online: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          stage_changed_at: now(Sequelize),
          closed_at: { type: Sequelize.DATE, allowNull: true },
          notes: { type: Sequelize.TEXT, allowNull: true },
          inquiry_id: fk(Sequelize, 'inquiries'),
          booking_id: fk(Sequelize, 'bookings'),
          order_id: fk(Sequelize, 'orders'),
          lead_id: fk(Sequelize, 'leads'),
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('deals', ['stage', 'closed_at'], opts);
      await queryInterface.addIndex('deals', ['owner_id', 'stage'], opts);
      await queryInterface.addIndex('deals', ['contact_id', 'brand'], opts);
      await queryInterface.addIndex('deals', ['inquiry_id'], opts);
      await queryInterface.addIndex('deals', ['booking_id'], opts);
      await queryInterface.addIndex('deals', ['order_id'], opts);
      await queryInterface.addIndex('deals', ['lead_id'], opts);

      await queryInterface.addColumn('leads', 'deal_id', fk(Sequelize, 'deals'), opts);

      await queryInterface.createTable(
        'deal_items',
        {
          id: id(Sequelize),
          deal_id: fk(Sequelize, 'deals', { allowNull: false, onDelete: 'CASCADE' }),
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          product_id: fk(Sequelize, 'products'),
          name: { type: Sequelize.STRING(200), allowNull: false },
          sku: { type: Sequelize.STRING(80), allowNull: true },
          quantity: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          unit_price: money(Sequelize),
          line_total: money(Sequelize),
          created_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('deal_items', ['deal_id', 'position'], opts);

      await queryInterface.addColumn(
        'inquiry_inboxes',
        'creates_deals',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        opts
      );
      await queryInterface.sequelize.query('UPDATE inquiry_inboxes SET creates_deals = true WHERE key IN (:keys)', {
        replacements: { keys: DEAL_INBOXES },
        transaction: t,
      });

      await renamePermission(queryInterface, t, 'sales:approve', 'sales:assign');
      await grant(queryInterface, t);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await grant(queryInterface, t, true);
      await renamePermission(queryInterface, t, 'sales:assign', 'sales:approve');
      await queryInterface.removeColumn('inquiry_inboxes', 'creates_deals', { transaction: t });
      await queryInterface.dropTable('deal_items', { transaction: t });
      await queryInterface.removeColumn('leads', 'deal_id', { transaction: t });
      await queryInterface.dropTable('deals', { transaction: t });
      await queryInterface.dropTable('leads', { transaction: t });
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
