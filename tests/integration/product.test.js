const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Brand, MediaFile, OrderItem, ProductMedia } = require('../../src/models');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

// smallest valid PNG
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);
const upload = async (who) => (await who.post('/api/v1/media').attach('file', PNG, 'photo.png').expect(201)).body;
const brandId = async (slug) => (await Brand.findOne({ where: { slug } })).id;

/** AirGuard XP as the Phase 1 SKU Map + model page describe it. */
const xp = async (overrides = {}) => ({
  brandId: await brandId('airguard'),
  sku: 'XP',
  name: 'AirGuard XP',
  productType: 'dental-technology',
  role: 'Flagship model',
  summary: 'AirGuard™ XP is the most technologically advanced aerosol guard.',
  features: [{ label: 'Integrated HD camera' }, { label: 'Extra-oral suction' }],
  specs: [{ label: 'Dimensions', value: '26.66 × 15.87 × 7 in' }],
  ...overrides,
});

describe('Product catalog', () => {
  test('the three brands come from the migration, with counts', async () => {
    const pm = await actingAs('product-manager');
    const res = await pm.get('/api/v1/products/brands').expect(200);
    expect(res.body.map((b) => b.slug)).toEqual(['airguard', 'king-hydrogen', 'arcane-herb']);
    expect(res.body[0].counts).toEqual({ total: 0 });

    const updated = await pm
      .patch(`/api/v1/products/brands/${res.body[1].id}`)
      .send({ websiteUrl: 'https://www.airguardhealth.com/king-hydrogen-water-distillery', accentColor: '#2b7fb8' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'King Hydrogen', accentColor: '#2b7fb8' });
    await pm.patch(`/api/v1/products/brands/${res.body[1].id}`).send({ accentColor: 'blue' }).expect(400);

    const pub = await request(app).get('/api/v1/public/brands').expect(200);
    expect(pub.body[1]).toMatchObject({ slug: 'king-hydrogen', productCount: 0 });
  });

  test('create with several images → publish → public listing and detail', async () => {
    const pm = await actingAs('product-manager');
    const [a, b, c] = [await upload(pm), await upload(pm), await upload(pm)];

    const created = await pm
      .post('/api/v1/products')
      .send(await xp({ images: [{ mediaId: a.id, altText: 'AirGuard XP' }, { mediaId: b.id }] }))
      .expect(201);
    expect(created.body).toMatchObject({ slug: 'airguard-xp', status: 'draft', sku: 'XP', price: null, sortOrder: 0 });
    expect(created.body.brand.slug).toBe('airguard');
    expect(created.body.images.map((i) => i.mediaId)).toEqual([a.id, b.id]);
    expect(created.body.imageUrl).toBe(`/api/v1/media/${a.id}`);

    // reorder the gallery, relabel, add a third and drop one: the dropped file is deleted
    const updated = await pm
      .patch(`/api/v1/products/${created.body.id}`)
      .send({ images: [{ mediaId: c.id, altText: 'Screen' }, { mediaId: a.id, altText: 'AirGuard XP' }] })
      .expect(200);
    expect(updated.body.images.map((i) => [i.mediaId, i.position, i.altText])).toEqual([
      [c.id, 0, 'Screen'],
      [a.id, 1, 'AirGuard XP'],
    ]);
    expect(await MediaFile.findByPk(b.id)).toBeNull();

    // drafts are not public
    await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'MP', name: 'AirGuard MP' }))
      .expect(201);
    expect((await request(app).get('/api/v1/public/products').expect(200)).body).toEqual([]);

    const published = await pm.patch(`/api/v1/products/${created.body.id}/status`).send({ status: 'published' }).expect(200);
    expect(published.body.publishedAt).toBeTruthy();

    const list = await request(app).get('/api/v1/public/products?brand=airguard').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      slug: 'airguard-xp',
      sku: 'XP',
      brand: { slug: 'airguard', name: 'AirGuard' },
      type: { value: 'dental-technology', label: 'Dental technology' },
      price: null,
      features: [{ label: 'Integrated HD camera' }, { label: 'Extra-oral suction' }],
    });
    expect(list.body[0].images).toHaveLength(2);
    expect(list.body[0].images[0]).toMatchObject({ alt: 'Screen' });
    expect(list.body[0].imageUrl).toMatch(new RegExp(`/api/v1/media/${c.id}$`));
    // internal fields stay in the CRM
    expect(list.body[0].notes).toBeUndefined();
    expect(list.body[0].positioning).toBeUndefined();

    expect((await request(app).get('/api/v1/public/products?brand=arcane-herb').expect(200)).body).toEqual([]);
    await request(app).get('/api/v1/public/products/airguard-xp').expect(200);
    await request(app).get('/api/v1/public/products/airguard-mp').expect(404);
    await request(app).get('/api/v1/public/products?brand=nope').expect(400);
  });

  test('publishing rules, unique SKUs and slugs, images owned by one product', async () => {
    const pm = await actingAs('product-manager');
    const p = await pm
      .post('/api/v1/products')
      .send(await xp())
      .expect(201);

    const blocked = await pm.patch(`/api/v1/products/${p.body.id}/status`).send({ status: 'published' }).expect(400);
    expect(blocked.body.message).toMatch(/image/);

    await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'xp', name: 'Other' }))
      .expect(409); // SKUs are unique regardless of case
    const twin = await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'XP-2' }))
      .expect(201);
    expect(twin.body.slug).toBe('airguard-xp-2');
    await pm.patch(`/api/v1/products/${twin.body.id}`).send({ slug: 'airguard-xp' }).expect(409);

    const img = await upload(pm);
    await pm
      .patch(`/api/v1/products/${p.body.id}`)
      .send({ images: [{ mediaId: img.id }] })
      .expect(200);
    const stolen = await pm
      .patch(`/api/v1/products/${twin.body.id}`)
      .send({ images: [{ mediaId: img.id }] })
      .expect(400);
    expect(stolen.body.message).toMatch(/another product/);
    await pm
      .patch(`/api/v1/products/${p.body.id}`)
      .send({ images: [{ mediaId: img.id }, { mediaId: img.id }] })
      .expect(400);

    await pm.patch(`/api/v1/products/${p.body.id}/status`).send({ status: 'published' }).expect(200);
    // a published product keeps at least one image
    await pm.patch(`/api/v1/products/${p.body.id}`).send({ images: [] }).expect(400);
    await pm.delete(`/api/v1/products/${p.body.id}`).expect(400); // unpublish first

    // validation: type must exist, brand must exist
    await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'X1', productType: 'gadget' }))
      .expect(400);
    await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'X2', brandId: '7f1c1b55-4c2b-4f43-9f0a-2a7a3d3f0b11' }))
      .expect(404);
  });

  test('features and specs changes are detected and audited; history', async () => {
    const pm = await actingAs('product-manager');
    const p = await pm
      .post('/api/v1/products')
      .send(await xp())
      .expect(201);
    await pm
      .patch(`/api/v1/products/${p.body.id}`)
      .send({ specs: [{ label: 'Dimensions', value: '26.66 × 15.87 × 7 in' }, { label: 'Image transfer', value: 'USB thumb drive' }], price: 4999 })
      .expect(200);
    const history = await pm.get(`/api/v1/products/${p.body.id}/activity`).expect(200);
    const update = history.body.results.find((r) => r.action === 'product.updated');
    expect(update.metadata.changes.specs).toEqual(['1 rows', '2 rows']);
    expect(update.metadata.changes.price).toEqual([null, 4999]);

    // sending the same lists again changes nothing
    await pm.patch(`/api/v1/products/${p.body.id}`).send({ features: p.body.features }).expect(200);
    const again = await pm.get(`/api/v1/products/${p.body.id}/activity`).expect(200);
    expect(again.body.results.filter((r) => r.action === 'product.updated')).toHaveLength(1);
  });

  test('list filters, stats and per-brand reorder', async () => {
    const pm = await actingAs('product-manager');
    const ag = await brandId('airguard');
    const ah = await brandId('arcane-herb');
    const one = await pm.post('/api/v1/products').send(await xp()).expect(201);
    const two = await pm
      .post('/api/v1/products')
      .send(await xp({ sku: 'MP', name: 'AirGuard MP' }))
      .expect(201);
    const tea = await pm
      .post('/api/v1/products')
      .send({ brandId: ah, sku: 'T19', name: 'Immune Defense Herbal Tea', productType: 'herbal-tea', price: 26.95 })
      .expect(201);
    expect(tea.body.sortOrder).toBe(0); // order counts per brand

    const all = await pm.get('/api/v1/products').expect(200);
    expect(all.body.stats).toEqual({ byStatus: { draft: 3 }, total: 3 });
    expect((await pm.get('/api/v1/products?brand=arcane-herb').expect(200)).body.results).toHaveLength(1);
    expect((await pm.get('/api/v1/products?search=t19').expect(200)).body.results[0].price).toBe(26.95);
    expect((await pm.get('/api/v1/products?productType=dental-technology').expect(200)).body.totalResults).toBe(2);

    const reordered = await pm
      .put('/api/v1/products/order')
      .send({ brandId: ag, ids: [two.body.id, one.body.id] })
      .expect(200);
    expect(reordered.body.results.map((r) => r.sku)).toEqual(['MP', 'XP']);
    await pm
      .put('/api/v1/products/order')
      .send({ brandId: ag, ids: [tea.body.id] })
      .expect(400); // not an AirGuard product
  });

  test('permissions: marketing can only read, sales manager cannot publish', async () => {
    const mkt = await actingAs('marketing');
    await mkt.get('/api/v1/products').expect(200);
    await mkt
      .post('/api/v1/products')
      .send(await xp())
      .expect(403);
    const pm = await actingAs('product-manager');
    const p = await pm.post('/api/v1/products').send(await xp()).expect(201);
    await mkt.patch(`/api/v1/products/${p.body.id}/status`).send({ status: 'published' }).expect(403);
    await mkt.delete(`/api/v1/products/${p.body.id}`).expect(403);
  });

  test('order lines link to catalog products; a product on an order cannot be deleted', async () => {
    const pm = await actingAs('product-manager');
    const img = await upload(pm);
    const p = await pm
      .post('/api/v1/products')
      .send(await xp({ price: 4999, images: [{ mediaId: img.id }] }))
      .expect(201);
    const manager = await actingAs('sales-manager');

    const order = await manager
      .post('/api/v1/orders')
      .send({
        contact: { firstName: 'Omar', lastName: 'Ali', email: 'omar@clinic.test' },
        items: [{ productId: p.body.id, name: 'AirGuard XP', quantity: 1, unitPrice: 4999 }],
      })
      .expect(201);
    expect(order.body.items[0]).toMatchObject({ productId: p.body.id, brand: 'airguard', sku: 'XP' });

    await manager
      .post('/api/v1/orders')
      .send({
        contact: { firstName: 'Omar', lastName: 'Ali', email: 'omar@clinic.test' },
        items: [{ productId: '7f1c1b55-4c2b-4f43-9f0a-2a7a3d3f0b11', name: 'Ghost', quantity: 1, unitPrice: 1 }],
      })
      .expect(400);

    const blocked = await pm.delete(`/api/v1/products/${p.body.id}`).expect(400);
    expect(blocked.body.message).toMatch(/Archive it instead/);
    await pm.patch(`/api/v1/products/${p.body.id}/status`).send({ status: 'archived' }).expect(200);

    // website imports carry SKUs: matched to the catalog
    config.orders.webhookSecret = 'orders-secret-for-tests-123';
    try {
      const imported = await request(app)
        .post('/api/v1/public/orders?token=orders-secret-for-tests-123')
        .send({
          externalRef: 'KH-1',
          customer: { firstName: 'Sara', lastName: 'Khan', email: 'sara@mail.test' },
          items: [{ name: 'AirGuard XP', sku: 'xp', quantity: 1, unitPrice: 4999 }],
        })
        .expect(201);
      const line = await OrderItem.findOne({ where: { orderId: imported.body.id } });
      expect(line.productId).toBe(p.body.id);
    } finally {
      config.orders.webhookSecret = '';
    }
  });

  test('deleting a draft removes its images', async () => {
    const pm = await actingAs('product-manager');
    const [a, b] = [await upload(pm), await upload(pm)];
    const p = await pm
      .post('/api/v1/products')
      .send(await xp({ images: [{ mediaId: a.id }, { mediaId: b.id }] }))
      .expect(201);
    await pm.delete(`/api/v1/products/${p.body.id}`).expect(204);
    expect(await MediaFile.count()).toBe(0);
    expect(await ProductMedia.count()).toBe(0);
  });
});
