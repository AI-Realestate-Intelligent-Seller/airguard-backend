'use strict';

/**
 * Phase 4: product catalog (table names from the CRM Overview: brands, products, product_media).
 *
 * brands         the three product families: AirGuard, King Hydrogen, Arcane Herb (seeded here,
 *                slugs match config/enums.js `brands`)
 * products       one row per SKU. Columns follow the Phase 1 "Portfolio SKU Map": SKU / code,
 *                product name, type, current role, price (USD), commercial positioning and
 *                primary source, plus the website content (summary, features, specifications)
 * product_media  any number of images per product, in display order (position 0 = main image);
 *                the bytes live in media_files like every other upload
 *
 * order_items.product_id (reserved in Phase 3) now references products.
 * The "products" permission module already exists; "products:publish" is added in config.
 */
const BRANDS = [
  {
    slug: 'airguard',
    name: 'AirGuard',
    website_url: 'https://www.airguardhealth.com/technology',
    accent_color: '#4067b1',
    sort_order: 0,
  },
  {
    slug: 'king-hydrogen',
    name: 'King Hydrogen',
    website_url: 'https://www.airguardhealth.com/king-hydrogen-water-distillery',
    accent_color: '#2b7fb8',
    sort_order: 1,
  },
  {
    slug: 'arcane-herb',
    name: 'Arcane Herb',
    website_url: 'https://arcaneherb.com/collections/all',
    accent_color: '#4f8a62',
    sort_order: 2,
  },
];

const ORDER_ITEM_FK = 'order_items_product_id_products_fk';

const id = (Sequelize) => ({ type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true });
const now = (Sequelize) => ({ type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') });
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
      await queryInterface.createTable(
        'brands',
        {
          id: id(Sequelize),
          slug: { type: Sequelize.STRING(40), allowNull: false, unique: true },
          name: { type: Sequelize.STRING(80), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          website_url: { type: Sequelize.STRING(500), allowNull: true },
          accent_color: { type: Sequelize.STRING(7), allowNull: true },
          logo_id: fk(Sequelize, 'media_files'),
          sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );

      await queryInterface.createTable(
        'products',
        {
          id: id(Sequelize),
          brand_id: fk(Sequelize, 'brands', { allowNull: false, onDelete: 'RESTRICT' }),
          sku: { type: Sequelize.STRING(40), allowNull: false, unique: true },
          slug: { type: Sequelize.STRING(160), allowNull: false, unique: true },
          name: { type: Sequelize.STRING(200), allowNull: false },
          product_type: { type: Sequelize.STRING(40), allowNull: false },
          role: { type: Sequelize.STRING(120), allowNull: true },
          summary: { type: Sequelize.TEXT, allowNull: true },
          positioning: { type: Sequelize.TEXT, allowNull: true },
          description: { type: Sequelize.TEXT, allowNull: true },
          best_for: { type: Sequelize.TEXT, allowNull: true },
          features: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          specs: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          price: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
          currency: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'USD' },
          source_url: { type: Sequelize.STRING(500), allowNull: true },
          notes: { type: Sequelize.TEXT, allowNull: true },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'draft' },
          featured: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          published_at: { type: Sequelize.DATE, allowNull: true },
          created_by_id: fk(Sequelize, 'users'),
          updated_by_id: fk(Sequelize, 'users'),
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('products', ['brand_id', 'sort_order'], opts);
      await queryInterface.addIndex('products', ['status'], opts);

      await queryInterface.createTable(
        'product_media',
        {
          id: id(Sequelize),
          product_id: fk(Sequelize, 'products', { allowNull: false, onDelete: 'CASCADE' }),
          media_id: fk(Sequelize, 'media_files', { allowNull: false, onDelete: 'CASCADE' }),
          alt_text: { type: Sequelize.STRING(255), allowNull: true },
          position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          created_at: now(Sequelize),
        },
        opts
      );
      await queryInterface.addIndex('product_media', ['product_id', 'position'], opts);
      await queryInterface.addIndex('product_media', ['media_id'], { unique: true, ...opts });

      // order lines may now point at a catalog product (ids written before the catalog existed can't)
      await queryInterface.sequelize.query('UPDATE order_items SET product_id = NULL WHERE product_id IS NOT NULL', opts);
      await queryInterface.addConstraint('order_items', {
        fields: ['product_id'],
        type: 'foreign key',
        name: ORDER_ITEM_FK,
        references: { table: 'products', field: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
        ...opts,
      });
      await queryInterface.addIndex('order_items', ['product_id'], opts);

      await queryInterface.bulkInsert(
        'brands',
        BRANDS.map((b) => ({ ...b, created_at: new Date(), updated_at: new Date() })),
        opts
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.removeIndex('order_items', ['product_id'], opts);
      await queryInterface.removeConstraint('order_items', ORDER_ITEM_FK, opts);
      // images belong to the catalog: drop their files too
      await queryInterface.sequelize.query(
        'DELETE FROM media_files WHERE id IN (SELECT media_id FROM product_media UNION SELECT logo_id FROM brands WHERE logo_id IS NOT NULL)',
        opts
      );
      for (const table of ['product_media', 'products', 'brands']) {
        await queryInterface.dropTable(table, opts);
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
