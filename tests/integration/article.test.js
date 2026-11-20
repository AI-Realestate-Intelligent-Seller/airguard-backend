const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { ActivityLog, MediaFile } = require('../../src/models');
const { actingAs, createUser } = require('../fixtures/user.fixture');
const { measure } = require('../../src/services/article.service');

setupTestDB();

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const BODY = `## Why aerosols matter\n\n${words(450)}\n\n- one\n- two\n\n[Read the study](https://example.com)`;
const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();

describe('Articles', () => {
  test('draft → publish → public listing and detail', async () => {
    const mkt = await actingAs('marketing');
    const created = await mkt
      .post('/api/v1/articles')
      .send({
        title: 'Clean Air in the Dental Clinic',
        category: 'health-safety',
        tags: ['Aerosols', ' aerosols ', 'Dentistry'],
        content: BODY,
      })
      .expect(201);
    expect(created.body).toMatchObject({
      slug: 'clean-air-in-the-dental-clinic',
      status: 'draft',
      tags: ['aerosols', 'dentistry'],
      readingMinutes: 2,
      scheduled: false,
    });
    expect(created.body).not.toHaveProperty('featured');
    expect(created.body).not.toHaveProperty('authorId');
    expect(created.body.wordCount).toBeGreaterThan(450);

    // publishing needs a summary
    const blocked = await mkt.patch(`/api/v1/articles/${created.body.id}/status`).send({ status: 'published' }).expect(400);
    expect(blocked.body.message).toMatch(/summary/);

    const media = await mkt.post('/api/v1/media').attach('file', PNG, 'cover.png').expect(201);
    await mkt
      .patch(`/api/v1/articles/${created.body.id}`)
      .send({
        excerpt: 'How filtration protects staff.',
        coverId: media.body.id,
        coverAlt: 'Dentist at work',
        seoTitle: 'Clean air for dentists',
      })
      .expect(200);
    const live = await mkt.patch(`/api/v1/articles/${created.body.id}/status`).send({ status: 'published' }).expect(200);
    expect(live.body.publishedAt).toBeTruthy();

    // drafts stay private
    await mkt.post('/api/v1/articles').send({ title: 'Unfinished' }).expect(201);
    const list = await request(app).get('/api/v1/public/articles').expect(200);
    expect(list.body.totalResults).toBe(1);
    const [card] = list.body.results;
    expect(card).toMatchObject({
      slug: 'clean-air-in-the-dental-clinic',
      category: { value: 'health-safety', label: 'Health & safety' },
      readingMinutes: 2,
      coverAlt: 'Dentist at work',
    });
    expect(card.content).toBeUndefined();
    expect(card).not.toHaveProperty('author');
    expect(card).not.toHaveProperty('featured');
    expect(card.coverUrl).toMatch(/^http:\/\/.+\/api\/v1\/media\//);

    const detail = await request(app).get('/api/v1/public/articles/clean-air-in-the-dental-clinic').expect(200);
    expect(detail.body).toMatchObject({
      contentFormat: 'markdown',
      seo: { title: 'Clean air for dentists', description: 'How filtration protects staff.' },
    });
    expect(detail.body.content).toContain('## Why aerosols matter');
    await request(app).get('/api/v1/public/articles/unfinished').expect(404);

    // filters
    expect((await request(app).get('/api/v1/public/articles?tag=dentistry').expect(200)).body.totalResults).toBe(1);
    expect((await request(app).get('/api/v1/public/articles?category=news').expect(200)).body.totalResults).toBe(0);
  });

  test('scheduling: a future date stays off the website until then; stats and filters', async () => {
    const mkt = await actingAs('marketing');
    const a = await mkt
      .post('/api/v1/articles')
      .send({ title: 'Coming soon', excerpt: 'Teaser', content: words(30) })
      .expect(201);
    const scheduled = await mkt
      .patch(`/api/v1/articles/${a.body.id}/status`)
      .send({ status: 'published', publishedAt: inDays(3) })
      .expect(200);
    expect(scheduled.body).toMatchObject({ status: 'published', scheduled: true });
    expect((await request(app).get('/api/v1/public/articles').expect(200)).body.totalResults).toBe(0);
    await request(app).get('/api/v1/public/articles/coming-soon').expect(404);

    const list = await mkt.get('/api/v1/articles?status=scheduled').expect(200);
    expect(list.body.results.map((r) => r.id)).toEqual([a.body.id]);
    expect(list.body.results[0].content).toBeUndefined(); // listing leaves the body out
    expect(list.body.stats).toMatchObject({ total: 1, scheduled: 1, published: 0, draft: 0 });
    expect((await mkt.get('/api/v1/articles?status=published').expect(200)).body.totalResults).toBe(0);

    // publish now
    const now = await mkt
      .patch(`/api/v1/articles/${a.body.id}/status`)
      .send({ status: 'published', publishedAt: new Date().toISOString() })
      .expect(200);
    expect(now.body.scheduled).toBe(false);
    expect((await request(app).get('/api/v1/public/articles').expect(200)).body.totalResults).toBe(1);

    // publishedAt is only allowed when publishing
    await mkt
      .patch(`/api/v1/articles/${a.body.id}/status`)
      .send({ status: 'draft', publishedAt: inDays(1) })
      .expect(400);
  });

  test('unpublish, delete rules, slug clashes, history and permissions', async () => {
    const mkt = await actingAs('marketing');
    const a = await mkt
      .post('/api/v1/articles')
      .send({ title: 'Product news', excerpt: 'x', content: words(10) })
      .expect(201);
    await mkt
      .post('/api/v1/articles')
      .send({ title: 'Product news' })
      .expect(201)
      .then((r) => expect(r.body.slug).toBe('product-news-2'));
    await mkt.post('/api/v1/articles').send({ title: 'Other', slug: 'product-news' }).expect(409);

    // featuring is gone: the route no longer exists
    await mkt.patch(`/api/v1/articles/${a.body.id}/featured`).send({ featured: true }).expect(404);

    await mkt.patch(`/api/v1/articles/${a.body.id}/status`).send({ status: 'published' }).expect(200);
    expect((await request(app).get('/api/v1/public/articles').expect(200)).body.results[0]).not.toHaveProperty('featured');
    await mkt.delete(`/api/v1/articles/${a.body.id}`).expect(400); // live articles must be unpublished first
    await mkt.patch(`/api/v1/articles/${a.body.id}/status`).send({ status: 'archived' }).expect(200);
    expect((await request(app).get('/api/v1/public/articles').expect(200)).body.totalResults).toBe(0);

    const history = await mkt.get(`/api/v1/articles/${a.body.id}/activity`).expect(200);
    expect(history.body.results.map((r) => r.action)).toEqual(
      expect.arrayContaining(['article.created', 'article.published', 'article.unpublished'])
    );

    const media = await mkt.post('/api/v1/media').attach('file', PNG, 'c.png').expect(201);
    await mkt.patch(`/api/v1/articles/${a.body.id}`).send({ coverId: media.body.id }).expect(200);
    await mkt.delete(`/api/v1/articles/${a.body.id}`).expect(204);
    expect(await MediaFile.findByPk(media.body.id)).toBeNull(); // cover removed with it
    expect(await ActivityLog.count({ where: { action: 'article.deleted' } })).toBe(1);

    const tags = await mkt.get('/api/v1/articles/tags').expect(200);
    expect(Array.isArray(tags.body)).toBe(true);

    // analysts can read but not write
    const analyst = await actingAs('analyst');
    await analyst.get('/api/v1/articles').expect(200);
    await analyst.post('/api/v1/articles').send({ title: 'Nope' }).expect(403);
    // a leftover author / featured field from an older client is ignored, not an error
    const ignored = await mkt
      .post('/api/v1/articles')
      .send({ title: 'Ghost', authorId: (await createUser('support-agent')).id, featured: true })
      .expect(201);
    expect(ignored.body).not.toHaveProperty('authorId');
    expect(ignored.body).not.toHaveProperty('featured');
    await mkt
      .post('/api/v1/articles')
      .send({ title: 'Too many', tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })
      .expect(400);
  });

  test('reading time ignores Markdown syntax', () => {
    expect(measure('')).toEqual({ wordCount: 0, readingMinutes: 0 });
    expect(measure('# Hi there\n\n**bold** [link text](https://x.y/z) ![img](a.png)').wordCount).toBe(5);
    expect(measure(words(1100)).readingMinutes).toBe(5);
  });
});
