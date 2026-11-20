const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Notification } = require('../../src/models');
const notificationService = require('../../src/services/notification.service');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

const newDeal = (who, body = {}) =>
  who.post('/api/v1/deals').send({ contact: { firstName: 'Ana', email: `ana${Math.random()}@x.test` }, brand: 'airguard', value: 5000, ...body }).expect(201);

describe('Notifications', () => {
  test('assigned to you: the assignee is told (not the person who did it); read, unread, delete', async () => {
    const manager = await actingAs('sales-manager', { firstName: 'Mia' });
    const rep = await actingAs('sales-executive');
    const deal = (await newDeal(manager, { ownerId: rep.user.id })).body;

    const list = (await rep.get('/api/v1/notifications').expect(200)).body;
    expect(list.unreadCount).toBe(1);
    expect(list.results[0]).toMatchObject({
      type: 'deal.assigned',
      category: 'sales',
      title: `Deal ${deal.reference} assigned to you`,
      link: `/sales/${deal.id}`,
      actorName: expect.stringContaining('Mia'),
      read: false,
    });
    expect((await manager.get('/api/v1/notifications').expect(200)).body.results).toHaveLength(0);

    const id = list.results[0].id;
    expect((await rep.post('/api/v1/notifications/read').send({ ids: [id] }).expect(200)).body).toEqual({ changed: 1, unreadCount: 0 });
    expect((await rep.post('/api/v1/notifications/read').send({ ids: [id], read: false }).expect(200)).body.unreadCount).toBe(1);
    expect((await rep.post('/api/v1/notifications/read').send({ all: true }).expect(200)).body.unreadCount).toBe(0);
    // someone else's notification can't be touched
    expect((await manager.post('/api/v1/notifications/read').send({ ids: [id], read: false }).expect(200)).body.changed).toBe(0);
    expect((await rep.post('/api/v1/notifications/delete').send({ read: true }).expect(200)).body.deleted).toBe(1);
    expect(await Notification.count()).toBe(0);
  });

  test('role-based: a website demo request reaches only people who schedule demos; muted categories stay quiet', async () => {
    const admin = await actingAs('super-admin');
    const agent = await actingAs('support-agent'); // no demos permission
    await request(app).post('/api/v1/public/demo-requests').send({ firstName: 'Sara', email: 'sara@clinic.test', brand: 'airguard' }).expect(201);
    expect((await admin.get('/api/v1/notifications').expect(200)).body.results.map((n) => n.type)).toContain('demo.requested');
    expect((await agent.get('/api/v1/notifications').expect(200)).body.unreadCount).toBe(0);

    const prefs = (await admin.patch('/api/v1/notifications/preferences').send({ muted: ['demos'], sound: true }).expect(200)).body;
    expect(prefs).toMatchObject({ muted: ['demos'], sound: true, toasts: true });
    expect(prefs.categories.map((c) => c.value)).toContain('demos');
    await request(app).post('/api/v1/public/demo-requests').send({ firstName: 'Tom', email: 'tom@clinic.test', brand: 'airguard' }).expect(201);
    expect((await admin.get('/api/v1/notifications?category=demos').expect(200)).body.totalResults).toBe(1);
  });

  test('a won deal reaches its owner and the sales managers, never the person who won it', async () => {
    const manager = await actingAs('sales-manager');
    const rep = await actingAs('sales-executive');
    const deal = (await newDeal(rep)).body;
    await rep.post(`/api/v1/deals/${deal.id}/stage`).send({ stage: 'won' }).expect(200);
    const mine = (await manager.get('/api/v1/notifications?status=unread').expect(200)).body.results;
    expect(mine.map((n) => n.type)).toEqual(['deal.won']);
    expect(mine[0].title).toBe(`${deal.reference} won · $5,000`);
    expect((await rep.get('/api/v1/notifications').expect(200)).body.results.filter((n) => n.type === 'deal.won')).toHaveLength(0);
  });

  test('your role changed: you are told', async () => {
    const admin = await actingAs('super-admin');
    const user = await actingAs('sales-executive');
    const roles = (await admin.get('/api/v1/roles').expect(200)).body;
    const analyst = (roles.results || roles).find((r) => r.slug === 'analyst');
    await admin.patch(`/api/v1/users/${user.user.id}/role`).send({ roleId: analyst.id }).expect(200);
    const n = (await user.get('/api/v1/notifications').expect(200)).body.results.find((x) => x.type === 'account.role_changed');
    expect(n).toMatchObject({ title: 'Your role is now Analyst', body: expect.stringContaining('Sales Executive'), link: '/profile/permissions' });
  });

  test('live stream: hello with the count, new notifications as they happen, then reconnect', async () => {
    const rep = await actingAs('sales-executive');
    const seconds = config.notifications.streamSeconds;
    config.notifications.streamSeconds = 1;
    try {
      setTimeout(() => {
        notificationService.notify({ to: rep.user.id, type: 'lead.new', title: 'New lead LEAD-0042', link: '/leads' });
      }, 300);
      const res = await rep
        .get('/api/v1/notifications/stream')
        .buffer(true)
        .parse((r, cb) => {
          let text = '';
          r.on('data', (c) => {
            text += c;
          });
          r.on('end', () => cb(null, text));
        })
        .expect(200);
      expect(res.headers['content-type']).toContain('text/event-stream');
      expect(res.body).toContain('event: hello\ndata: {"unreadCount":0');
      expect(res.body).toMatch(/event: notification\ndata: .*"title":"New lead LEAD-0042"/);
      expect(res.body).toContain('event: reconnect');
    } finally {
      config.notifications.streamSeconds = seconds;
    }
    // catching up after a reconnect
    const since = new Date(Date.now() - 60000).toISOString();
    expect((await rep.get(`/api/v1/notifications?since=${since}`).expect(200)).body.results.map((n) => n.title)).toEqual(['New lead LEAD-0042']);
    await request(app).get('/api/v1/notifications/stream').expect(401);
  });

  test('a new user starts with default preferences', async () => {
    const someone = await createUser('analyst');
    expect(someone.notificationPrefs).toEqual({});
    const who = await actingAs('analyst');
    expect((await who.get('/api/v1/notifications/preferences').expect(200)).body).toMatchObject({ muted: [], toasts: true, sound: false, desktop: false });
  });
});
