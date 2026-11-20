const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { NewsletterSubscription } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const sent = (template) => outbox.filter((m) => m.template === template);
const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();

describe('Emails', () => {
  test('demo: request confirmation, scheduled, rescheduled, owner notified, cancel respects notifyCustomer', async () => {
    await request(app)
      .post('/api/v1/public/demo-requests')
      .send({ firstName: 'Sara', email: 'sara@clinic.test', brand: 'airguard', productName: 'XP <b>', message: 'hi' })
      .expect(201);
    expect(sent('demoRequestReceived')).toHaveLength(1);
    expect(sent('demoRequestReceived')[0]).toMatchObject({
      to: 'sara@clinic.test',
      subject: expect.stringContaining('DEM-0001'),
    });
    expect(sent('demoRequestReceived')[0].html).not.toContain('<b>'); // customer input is escaped

    const manager = await actingAs('sales-manager');
    const exec = await createUser('sales-executive');
    const list = await manager.get('/api/v1/bookings').expect(200);
    const id = list.body.results[0].id;

    await manager
      .post(`/api/v1/bookings/${id}/schedule`)
      .send({ scheduledAt: inDays(2), ownerId: exec.id, location: 'https://meet.test/x' })
      .expect(200);
    expect(sent('demoScheduled')[0].subject).toMatch(/confirmed/);
    expect(sent('demoScheduled')[0].html).toContain('https://meet.test/x');
    expect(sent('assignedToYou')).toEqual([expect.objectContaining({ to: exec.email })]);

    await manager
      .post(`/api/v1/bookings/${id}/schedule`)
      .send({ scheduledAt: inDays(3) })
      .expect(200);
    expect(sent('demoScheduled')[1].subject).toMatch(/rescheduled/);
    expect(sent('assignedToYou')).toHaveLength(1); // same owner → no repeat

    await manager.post(`/api/v1/bookings/${id}/transition`).send({ action: 'cancel', notifyCustomer: false }).expect(200);
    expect(sent('demoCancelled')).toHaveLength(0);
  });

  test('support: confirmation, reply emailed (with status), notes never emailed, assignee notified', async () => {
    await request(app)
      .post('/api/v1/public/support-tickets')
      .send({ firstName: 'Nora', email: 'nora@test.local', subject: 'Warranty claim', message: 'Unit stopped working' })
      .expect(201);
    expect(sent('ticketReceived')[0]).toMatchObject({ to: 'nora@test.local', subject: expect.stringContaining('TCK-0001') });

    const ops = await actingAs('operations-manager');
    const agent = await createUser('support-agent');
    const { body: page } = await ops.get('/api/v1/support/tickets').expect(200);
    const id = page.results[0].id;

    const note = await ops
      .post(`/api/v1/support/tickets/${id}/messages`)
      .send({ body: 'internal', kind: 'note' })
      .expect(201);
    expect(note.body.email).toBeNull();
    expect(sent('ticketReply')).toHaveLength(0);

    const reply = await ops
      .post(`/api/v1/support/tickets/${id}/messages`)
      .send({ body: 'Please try a reset.', status: 'resolved' })
      .expect(201);
    expect(reply.body.email).toEqual({ to: 'nora@test.local', sent: true });
    expect(sent('ticketReply')[0].subject).toBe('Re: [TCK-0001] Warranty claim');
    expect(sent('ticketReply')[0].html).toContain('resolved');

    await ops.patch(`/api/v1/support/tickets/${id}/assignee`).send({ assigneeId: agent.id }).expect(200);
    expect(sent('assignedToYou')[0].to).toBe(agent.email);

    // staff-created ticket: confirmation only when asked
    await ops
      .post('/api/v1/support/tickets')
      .send({ contact: { firstName: 'Ali', email: 'ali@test.local' }, subject: 'Phone call', message: 'm' })
      .expect(201);
    expect(sent('ticketReceived')).toHaveLength(1);
    await ops
      .post('/api/v1/support/tickets')
      .send({
        contact: { firstName: 'Ali', email: 'ali@test.local' },
        subject: 'Phone call 2',
        message: 'm',
        notifyCustomer: true,
      })
      .expect(201);
    expect(sent('ticketReceived')).toHaveLength(2);
  });

  test('newsletter: welcome with one-click unsubscribe; unsubscribe pages work', async () => {
    await request(app).post('/api/v1/public/newsletter/subscribe').send({ email: 'reader@test.local' }).expect(200);
    const [mail] = sent('newsletterWelcome');
    expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const sub = await NewsletterSubscription.findOne();
    expect(mail.html).toContain(`unsubscribe?token=${sub.unsubscribeToken}`);

    // subscribing again while subscribed doesn't spam
    await request(app).post('/api/v1/public/newsletter/subscribe').send({ email: 'reader@test.local' }).expect(200);
    expect(sent('newsletterWelcome')).toHaveLength(1);

    const pageRes = await request(app)
      .get(`/api/v1/public/newsletter/unsubscribe?token=${sub.unsubscribeToken}`)
      .expect(200);
    expect(pageRes.text).toContain('Unsubscribe from the newsletter?');
    await request(app).get('/api/v1/public/newsletter/unsubscribe?token=nope').expect(404);

    const done = await request(app)
      .post(`/api/v1/public/newsletter/unsubscribe/one-click?token=${sub.unsubscribeToken}`)
      .type('form')
      .send('List-Unsubscribe=One-Click')
      .expect(200);
    expect(done.text).toContain('been unsubscribed');
    await sub.reload();
    expect(sub.status).toBe('unsubscribed');
  });

  test('users: account created and password reset notices never contain the password', async () => {
    const admin = await actingAs('super-admin');
    const { body: roles } = await admin.get('/api/v1/roles').expect(200);
    const role = roles.find((r) => r.slug === 'analyst');
    const created = await admin
      .post('/api/v1/users')
      .send({ firstName: 'Lena', email: 'lena@test.local', roleId: role.id, password: 'Secret12345' })
      .expect(201);
    expect(sent('accountCreated')[0]).toMatchObject({ to: 'lena@test.local' });
    expect(sent('accountCreated')[0].html).not.toContain('Secret12345');

    await admin.post(`/api/v1/users/${created.body.id}/reset-password`).send({ password: 'NewSecret999' }).expect(204);
    expect(sent('passwordReset')[0].to).toBe('lena@test.local');
    expect(sent('passwordReset')[0].html).not.toContain('NewSecret999');
  });
});
