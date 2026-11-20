const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { NewsletterSubscription } = require('../../src/models');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

const subscribe = (body) => request(app).post('/api/v1/public/newsletter/subscribe').send(body);

describe('Newsletter', () => {
  test('public subscribe is idempotent and unsubscribe works with the token', async () => {
    await subscribe({ email: 'Reader@Test.local', firstName: 'Rae' }).expect(200);
    await subscribe({ email: 'reader@test.local' }).expect(200);
    expect(await NewsletterSubscription.count()).toBe(1);

    const sub = await NewsletterSubscription.findOne();
    expect(sub.toJSON().unsubscribeToken).toBeUndefined(); // never serialized
    await request(app)
      .post('/api/v1/public/newsletter/unsubscribe')
      .send({ token: sub.unsubscribeToken, reason: 'Too many emails' })
      .expect(200);
    await sub.reload();
    expect(sub).toMatchObject({ status: 'unsubscribed', unsubscribeReason: 'Too many emails' });

    await request(app)
      .post('/api/v1/public/newsletter/unsubscribe')
      .send({ token: 'a'.repeat(48) })
      .expect(404);

    // signing up again on the website re-subscribes (their own opt-in) with a fresh token
    const oldToken = sub.unsubscribeToken;
    await subscribe({ email: 'reader@test.local' }).expect(200);
    await sub.reload();
    expect(sub.status).toBe('subscribed');
    expect(sub.unsubscribeToken).not.toBe(oldToken);
  });

  test('staff add, consent guard, status changes, stats and CSV export', async () => {
    const mkt = await actingAs('marketing');
    const added = await mkt
      .post('/api/v1/newsletter/subscribers')
      .send({ email: 'lead@test.local', firstName: '=cmd', source: 'event' })
      .expect(201);
    await mkt.post('/api/v1/newsletter/subscribers').send({ email: 'lead@test.local' }).expect(409);

    await mkt
      .patch(`/api/v1/newsletter/subscribers/${added.body.id}/status`)
      .send({ status: 'unsubscribed', reason: 'Asked by phone' })
      .expect(200);
    // staff can't silently re-add someone who unsubscribed
    const blocked = await mkt.post('/api/v1/newsletter/subscribers').send({ email: 'lead@test.local' }).expect(409);
    expect(blocked.body.message).toMatch(/unsubscribed earlier/);

    await subscribe({ email: 'web@test.local' }).expect(200);
    const stats = await mkt.get('/api/v1/newsletter/stats?days=7').expect(200);
    expect(stats.body).toMatchObject({ subscribed: 1, unsubscribed: 1, newInPeriod: 2, lostInPeriod: 1 });
    expect(stats.body.series).toHaveLength(7);
    expect(stats.body.series.at(-1)).toMatchObject({ subscribed: 2, unsubscribed: 1, total: 1 });

    const list = await mkt.get('/api/v1/newsletter/subscribers?status=subscribed').expect(200);
    expect(list.body.results.map((r) => r.email)).toEqual(['web@test.local']);

    const csv = await mkt.get('/api/v1/newsletter/subscribers/export').expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('"lead@test.local"');
    expect(csv.text).toContain(`"'=cmd"`); // formula injection neutralised

    await mkt.delete(`/api/v1/newsletter/subscribers/${added.body.id}`).expect(204);
  });

  test('permissions', async () => {
    const analyst = await actingAs('analyst');
    await analyst.get('/api/v1/newsletter/subscribers').expect(200);
    await analyst.post('/api/v1/newsletter/subscribers').send({ email: 'x@test.local' }).expect(403);
    const agent = await actingAs('support-agent');
    await agent.get('/api/v1/newsletter/stats').expect(403);
  });
});
