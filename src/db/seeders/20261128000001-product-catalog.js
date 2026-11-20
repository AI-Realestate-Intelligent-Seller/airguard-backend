'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const catalog = require('../seed-data/product-catalog');

/**
 * Fills the product catalog from the Phase 1 documents (see seed-data/product-catalog.js):
 * 4 AirGuard models, 5 King Hydrogen editions, 38 Arcane Herb teas and 1 accessory, with the
 * product photos the marketing site already uses. Runs only while the products table is
 * empty, so CRM edits are never overwritten.
 *
 * Products with a photo are published; King Guard (no photo yet) stays a draft.
 * With STORAGE_DRIVER=s3 the images go to the storage bucket, otherwise into Postgres.
 *
 *   npx sequelize-cli db:seed --seed 20261128000001-product-catalog.js
 */
const IMAGES_DIR = path.resolve(__dirname, '../../../../frontend-2/public/images/site');

const storage = () => {
  try {
    // needs the app config (.env); without it fall back to storing bytes in Postgres
    // eslint-disable-next-line global-require
    const service = require('../../services/storage.service');
    return service.isEnabled() ? service : null;
  } catch {
    return null;
  }
};

/** The API caches the public catalog (Redis); rows written here bypass the service, so drop it. */
const dropCachedCatalog = async () => {
  try {
    // eslint-disable-next-line global-require
    const cache = require('../../services/cache.service');
    await cache.invalidate('products');
    await cache.close?.();
  } catch {
    // no cache configured
  }
};

module.exports = {
  async up(queryInterface) {
    const db = queryInterface.sequelize;
    const [[{ count }]] = await db.query('SELECT COUNT(*)::int AS count FROM products');
    if (count > 0) return;

    const [brands] = await db.query('SELECT id, slug FROM brands');
    const brandId = Object.fromEntries(brands.map((b) => [b.slug, b.id]));
    const bucket = storage();
    const now = new Date();
    let missing = 0;

    const saveImage = async (file) => {
      const full = path.join(IMAGES_DIR, file);
      if (!fs.existsSync(full)) {
        missing += 1;
        return null;
      }
      const data = fs.readFileSync(full);
      const id = crypto.randomUUID();
      const filename = path.basename(file);
      if (bucket) {
        const key = bucket.objectKey(id, 'image/webp');
        await bucket.putObject(key, data, 'image/webp');
        await db.query(
          `INSERT INTO media_files (id, filename, mime_type, size, storage_key, created_at)
           VALUES (:id, :filename, 'image/webp', :size, :key, now())`,
          { replacements: { id, filename, size: data.length, key } }
        );
      } else {
        await db.query(
          `INSERT INTO media_files (id, filename, mime_type, size, data, created_at)
           VALUES (:id, :filename, 'image/webp', :size, :data, now())`,
          { replacements: { id, filename, size: data.length, data } }
        );
      }
      return id;
    };

    for (const [brand, products] of Object.entries(catalog)) {
      if (!brandId[brand]) throw new Error(`Brand ${brand} is missing — run the migrations first`);
      for (const [index, p] of products.entries()) {
        const mediaIds = (await Promise.all(p.images.map(saveImage))).filter(Boolean);
        const publish = !p.draft && mediaIds.length > 0;
        const [[row]] = await db.query(
          `INSERT INTO products (brand_id, sku, slug, name, product_type, role, summary, positioning, best_for,
                                 features, specs, price, currency, source_url, notes, status, featured, sort_order,
                                 published_at, created_at, updated_at)
           VALUES (:brandId, :sku, :slug, :name, :productType, :role, :summary, :positioning, :bestFor,
                   CAST(:features AS jsonb), CAST(:specs AS jsonb), :price, 'USD', :sourceUrl, :notes, :status, :featured,
                   :sortOrder, :publishedAt, :now, :now)
           RETURNING id`,
          {
            replacements: {
              brandId: brandId[brand],
              sku: p.sku,
              slug: p.slug,
              name: p.name,
              productType: p.productType,
              role: p.role ?? null,
              summary: p.summary ?? null,
              positioning: p.positioning ?? null,
              bestFor: p.bestFor ?? null,
              features: JSON.stringify((p.features || []).map((label) => ({ label }))),
              specs: JSON.stringify((p.specs || []).map(([label, value]) => ({ label, value }))),
              price: p.price ?? null,
              sourceUrl: p.sourceUrl ?? null,
              notes: p.notes ?? null,
              status: publish ? 'published' : 'draft',
              featured: !!p.featured,
              sortOrder: index,
              publishedAt: publish ? now : null,
              now,
            },
          }
        );
        for (const [position, mediaId] of mediaIds.entries()) {
          await db.query(
            `INSERT INTO product_media (product_id, media_id, alt_text, position, created_at)
             VALUES (:productId, :mediaId, :alt, :position, now())`,
            { replacements: { productId: row.id, mediaId, alt: p.name, position } }
          );
        }
      }
    }
    await dropCachedCatalog();
    // eslint-disable-next-line no-console
    if (missing) console.warn(`Product catalog: ${missing} image(s) not found in ${IMAGES_DIR}; add them in the CRM.`);
  },

  async down(queryInterface) {
    const db = queryInterface.sequelize;
    const skus = Object.values(catalog).flatMap((list) => list.map((p) => p.sku));
    await db.query(
      `DELETE FROM media_files WHERE id IN (
         SELECT pm.media_id FROM product_media pm JOIN products p ON p.id = pm.product_id WHERE p.sku IN (:skus))`,
      { replacements: { skus } }
    );
    await db.query('DELETE FROM products WHERE sku IN (:skus)', { replacements: { skus } });
    await dropCachedCatalog();
  },
};
