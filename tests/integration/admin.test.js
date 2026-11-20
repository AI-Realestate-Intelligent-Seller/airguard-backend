const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { Order } = require('../../src/models');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

describe('Admin dashboard (GET /admin/overview)', () => {
  test('super admin sees every module for the period, with the change against the period before', async () => {
    const admin = await actingAs('super-admin');
    const rep = await createUser('sales-executive');

    // sales: two orders now, one 40 days ago (previous 30-day period), one cancelled (ignored)
    const order = (body) =>
      admin
        .post('/api/v1/orders')
        .send({ contact: { firstName: 'Ana', email: 'ana@x.test' }, status: 'confirmed', ...body })
        .expect(201);
    await order({ items: [{ name: 'AirGuard XP', brand: 'airguard', quantity: 1, unitPrice: 4000 }] });
    await order({ items: [{ name: 'Herbal Tea', brand: 'arcane-herb', quantity: 4, unitPrice: 25 }] });
    const old = (await order({ items: [{ name: 'SimpleStill', brand: 'king-hydrogen', quantity: 1, unitPrice: 1050 }] })).body;
    await Order.update({ placedAt: new Date(Date.now() - 40 * 864e5) }, { where: { id: old.id } });
    const cancelled = (await order({ items: [{ name: 'X', quantity: 1, unitPrice: 999 }] })).body;
    await admin.post(`/api/v1/orders/${cancelled.id}/status`).send({ status: 'cancelled' }).expect(200);

    // pipeline: one won by the rep, one open
    const deal = (await admin.post('/api/v1/deals').send({ contact: { firstName: 'Bo', email: 'bo@x.test' }, brand: 'airguard', value: 9000, ownerId: rep.id }).expect(201)).body;
    await admin.post(`/api/v1/deals/${deal.id}/stage`).send({ stage: 'won' }).expect(200);
    await admin.post('/api/v1/deals').send({ contact: { firstName: 'Cy', email: 'cy@x.test' }, brand: 'king-hydrogen', value: 1200, stage: 'negotiation' }).expect(201);
    await admin.post('/api/v1/leads').send({ contact: { firstName: 'Di', email: 'di@x.test' }, source: 'event' }).expect(201);
    await request(app)
      .post('/api/v1/public/inquiries')
      .send({ inbox: 'general', firstName: 'Ed', email: 'ed@x.test', subject: 'Hello', message: 'A question about filters' })
      .expect(201);

    const res = await admin.get('/api/v1/admin/overview?days=30').expect(200);
    const o = res.body;
    expect(o.range).toMatchObject({ days: 30, unit: 'day', currency: 'USD' });
    expect(o.kpis.revenue).toEqual({ current: 4100, previous: 1050, change: 290.5 });
    expect(o.kpis.orders).toEqual({ current: 2, previous: 1, change: 100 });
    expect(o.kpis.wonValue.current).toBe(9000);
    expect(o.kpis.newLeads.current).toBe(1);
    expect(o.kpis.inquiries.current).toBe(1);
    expect(o.series).toHaveLength(30);
    expect(o.series.reduce((n, d) => n + d.revenue, 0)).toBe(4100);
    expect(o.series.reduce((n, d) => n + d.won, 0)).toBe(1);
    expect(o.sales.byBrand).toEqual([
      { brand: 'airguard', revenue: 4000, units: 1 },
      { brand: 'arcane-herb', revenue: 100, units: 4 },
    ]);
    expect(o.sales.topProducts[0]).toMatchObject({ name: 'AirGuard XP', units: 1, revenue: 4000 });
    expect(o.pipeline).toMatchObject({ open: 1, openValue: 1200, won: 1, winRate: 100 });
    expect(o.pipeline.byStage.find((s) => s.stage === 'negotiation')).toMatchObject({ count: 1, value: 1200, probability: 80 });
    expect(o.pipeline.team[0]).toMatchObject({ id: rep.id, won: 1, wonValue: 9000 });
    expect(o.leads.bySource).toEqual([{ source: 'event', count: 1 }]);
    expect(o.inquiries.byInbox.find((b) => b.key === 'general')).toMatchObject({ created: 1, open: 1 });
    expect(o.people.active).toBe(2);
    expect(o.people.byRole.map((r) => r.name)).toEqual(expect.arrayContaining(['Super Admin', 'Sales Executive']));

    expect((await admin.get('/api/v1/admin/overview?days=365').expect(200)).body.range.unit).toBe('week');
    await admin.get('/api/v1/admin/overview?days=12').expect(400);
  });

  test('nobody but the Super Admin role can open it', async () => {
    for (const slug of ['operations-manager', 'sales-manager', 'analyst']) {
      const who = await actingAs(slug);
      await who.get('/api/v1/admin/overview').expect(403);
    }
    await request(app).get('/api/v1/admin/overview').expect(401);
  });
});
