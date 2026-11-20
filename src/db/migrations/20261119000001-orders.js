'use strict';

/**
 * Phase 3: orders & deliveries.
 *
 * orders       a sale (ORD-0001): customer, money, payment, shipping address, links to the
 *              inquiry / demo it came from, and external_ref for website purchases
 * order_items  what was bought: name, brand, SKU, quantity, unit price (product_id is kept for
 *              the Phase 4 catalog; no FK yet)
 * shipments    deliveries for an order: carrier, tracking number, status, which items (JSONB)
 *
 * New permission module "orders"; "sales" keeps leads, deals and quotes.
 */
const ROLE_GRANTS = {
  'operations-manager': ['orders:*'],
  'sales-manager': ['orders:*'],
  'sales-executive': ['orders:read', 'orders:create', 'orders:update'],
  'support-agent': ['orders:read'],
  analyst: ['orders:read'],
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
const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'orders',
        {
          id: id(Sequelize),
          number: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
          contact_id: fk(Sequelize, 'contacts', { allowNull: false, onDelete: 'RESTRICT' }),
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'pending' },
          source: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' },
          external_ref: { type: Sequelize.STRING(80), allowNull: true },
          currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'PKR' },
          subtotal: money(Sequelize),
          discount_total: money(Sequelize),
          shipping_fee: money(Sequelize),
          tax_total: money(Sequelize),
          total: money(Sequelize),
          payment_status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'unpaid' },
          payment_method: { type: Sequelize.STRING(30), allowNull: true },
          amount_paid: money(Sequelize),
          shipping_address: { type: Sequelize.JSONB, allowNull: true },
          customer_note: { type: Sequelize.TEXT, allowNull: true },
          notes: { type: Sequelize.TEXT, allowNull: true },
          owner_id: fk(Sequelize, 'users'),
          inquiry_id: fk(Sequelize, 'inquiries'),
          booking_id: fk(Sequelize, 'bookings'),
          placed_at: now(Sequelize),
          confirmed_at: { type: Sequelize.DATE, allowNull: true },
          shipped_at: { type: Sequelize.DATE, allowNull: true },
          delivered_at: { type: Sequelize.DATE, allowNull: true },
          cancelled_at: { type: Sequelize.DATE, allowNull: true },
          cancel_reason: { type: Sequelize.STRING(500), allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('orders', ['status', 'placed_at'], opts);
      await queryInterface.addIndex('orders', ['contact_id'], opts);
      await queryInterface.addIndex('orders', ['owner_id'], opts);
      await queryInterface.addIndex('orders', ['inquiry_id'], opts);
      await queryInterface.addIndex('orders', ['booking_id'], opts);
      // website purchases are imported once per (source, external_ref)
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX orders_external_ref ON orders (source, external_ref) WHERE external_ref IS NOT NULL',
        opts
      );

      await queryInterface.createTable(
        'order_items',
        {
          id: id(Sequelize),
          order_id: fk(Sequelize, 'orders', { allowNull: false, onDelete: 'CASCADE' }),
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          product_id: { type: Sequelize.UUID, allowNull: true }, // Phase 4 catalog
          brand: { type: Sequelize.STRING(40), allowNull: true },
          name: { type: Sequelize.STRING(200), allowNull: false },
          sku: { type: Sequelize.STRING(80), allowNull: true },
          quantity: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          unit_price: money(Sequelize),
          discount: money(Sequelize),
          line_total: money(Sequelize),
          created_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('order_items', ['order_id', 'position'], opts);
      await queryInterface.addIndex('order_items', ['brand'], opts);

      await queryInterface.createTable(
        'shipments',
        {
          id: id(Sequelize),
          order_id: fk(Sequelize, 'orders', { allowNull: false, onDelete: 'CASCADE' }),
          carrier: { type: Sequelize.STRING(40), allowNull: false },
          carrier_name: { type: Sequelize.STRING(80), allowNull: true }, // when carrier = other
          tracking_number: { type: Sequelize.STRING(120), allowNull: true },
          tracking_url: { type: Sequelize.STRING(500), allowNull: true },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'pending' },
          items: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] }, // [{ orderItemId, quantity }]
          shipped_at: { type: Sequelize.DATE, allowNull: true },
          estimated_delivery: { type: Sequelize.DATEONLY, allowNull: true },
          delivered_at: { type: Sequelize.DATE, allowNull: true },
          notes: { type: Sequelize.TEXT, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('shipments', ['order_id'], opts);
      await queryInterface.addIndex('shipments', ['status'], opts);
      await queryInterface.addIndex('shipments', ['tracking_number'], opts);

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
      for (const table of ['shipments', 'order_items', 'orders']) {
        await queryInterface.dropTable(table, { transaction: t });
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
