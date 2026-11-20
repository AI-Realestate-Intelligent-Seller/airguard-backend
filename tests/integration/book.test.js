const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { MediaFile } = require('../../src/models');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

// smallest valid PNG
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);

const upload = (who, buf = PNG, name = 'cover.png') => who.post('/api/v1/media').attach('file', buf, name);

describe('Bookstore', () => {
  test('create draft → upload cover → publish → public listing', async () => {
    const mkt = await actingAs('marketing');
    const created = await mkt
      .post('/api/v1/books')
      .send({ title: '30 Días', subtitle: 'Garantiza que mejorarás', author: 'Dr. James Orrington', price: 19.99 })
      .expect(201);
    expect(created.body).toMatchObject({ slug: '30-dias', status: 'draft', price: 19.99, sortOrder: 0 });

    // can't publish without a cover
    const blocked = await mkt.patch(`/api/v1/books/${created.body.id}/status`).send({ status: 'published' }).expect(400);
    expect(blocked.body.message).toMatch(/cover image/);

    const media = await upload(mkt).expect(201);
    expect(media.body.url).toBe(`/api/v1/media/${media.body.id}`);
    expect(media.body.data).toBeUndefined();

    await mkt.patch(`/api/v1/books/${created.body.id}`).send({ coverId: media.body.id, spineColor: '#2d4a63' }).expect(200);
    const published = await mkt.patch(`/api/v1/books/${created.body.id}/status`).send({ status: 'published' }).expect(200);
    expect(published.body.publishedAt).toBeTruthy();

    // drafts are not public
    await mkt.post('/api/v1/books').send({ title: 'Unfinished', author: 'Someone' }).expect(201);
    const pub = await request(app).get('/api/v1/public/books').expect(200);
    expect(pub.body).toHaveLength(1);
    expect(pub.body[0]).toMatchObject({ slug: '30-dias', title: '30 Días', shortTitle: '30 Días', spineColor: '#2d4a63' });
    expect(pub.body[0].coverUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/media\//);
    expect(pub.body[0].createdById).toBeUndefined();

    await request(app).get('/api/v1/public/books/30-dias').expect(200);
    await request(app).get('/api/v1/public/books/unfinished').expect(404);

    // the cover is served publicly, cacheable and embeddable cross-origin
    const img = await request(app).get(`/api/v1/media/${media.body.id}`).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(img.headers['cache-control']).toMatch(/immutable/);
  });

  test('slugs stay unique, reorder, delete rules', async () => {
    const mkt = await actingAs('marketing');
    const a = await mkt.post('/api/v1/books').send({ title: 'Liquid Assets', author: 'A' }).expect(201);
    const b = await mkt.post('/api/v1/books').send({ title: 'Liquid Assets', author: 'B' }).expect(201);
    expect(b.body.slug).toBe('liquid-assets-2');
    await mkt.patch(`/api/v1/books/${b.body.id}`).send({ slug: 'liquid-assets' }).expect(409);

    const reordered = await mkt
      .put('/api/v1/books/order')
      .send({ ids: [b.body.id, a.body.id] })
      .expect(200);
    expect(reordered.body.results.map((r) => r.id)).toEqual([b.body.id, a.body.id]);

    const media = await upload(mkt).expect(201);
    await mkt.patch(`/api/v1/books/${a.body.id}`).send({ coverId: media.body.id }).expect(200);
    await mkt.patch(`/api/v1/books/${a.body.id}/status`).send({ status: 'published' }).expect(200);
    await mkt.delete(`/api/v1/books/${a.body.id}`).expect(400); // unpublish first
    await mkt.patch(`/api/v1/books/${a.body.id}/status`).send({ status: 'draft' }).expect(200);
    await mkt.delete(`/api/v1/books/${a.body.id}`).expect(204);
    expect(await MediaFile.count()).toBe(0); // cover removed with the book
  });

  test('uploads reject non-images and spoofed types', async () => {
    const mkt = await actingAs('marketing');
    await upload(mkt, Buffer.from('<svg onload=alert(1)></svg>'), 'x.png').expect(400);
    await upload(mkt, Buffer.from('not an image at all'), 'x.jpg').expect(400);
    await request(app).post('/api/v1/media').attach('file', PNG, 'a.png').expect(401);
  });

  test('permissions: only books:publish can publish', async () => {
    const analyst = await actingAs('analyst');
    await analyst.get('/api/v1/books').expect(200);
    await analyst.post('/api/v1/books').send({ title: 'X', author: 'Y' }).expect(403);
    const sales = await actingAs('sales-executive');
    await sales.get('/api/v1/books').expect(403);
  });
});
