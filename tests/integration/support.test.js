const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

const contact = { firstName: 'Omar', lastName: 'Ali', email: 'omar@test.local' };

describe('Support tickets', () => {
  test('create → reply → customer reply → resolve, with conversation history', async () => {
    const agent = await actingAs('support-agent');
    const created = await agent
      .post('/api/v1/support/tickets')
      .send({
        contact,
        subject: 'Filter light stays red',
        message: 'The filter light is red after replacing it.',
        category: 'technical',
        priority: 'high',
        channel: 'phone',
      })
      .expect(201);
    expect(created.body).toMatchObject({ reference: 'TCK-0001', status: 'new', priority: 'high' });
    expect(created.body.messages).toHaveLength(1);
    expect(created.body.messages[0]).toMatchObject({ authorType: 'customer' });
    const id = created.body.id;

    const replied = await agent
      .post(`/api/v1/support/tickets/${id}/messages`)
      .send({ body: 'Please hold the reset button for 5s.' })
      .expect(201);
    expect(replied.body.status).toBe('pending');
    expect(replied.body.firstResponseAt).toBeTruthy();

    const note = await agent
      .post(`/api/v1/support/tickets/${id}/messages`)
      .send({ body: 'Known issue on batch 12', kind: 'note' })
      .expect(201);
    expect(note.body.messages.at(-1)).toMatchObject({ isInternal: true, authorType: 'staff' });
    expect(note.body.status).toBe('pending');

    const back = await agent
      .post(`/api/v1/support/tickets/${id}/messages`)
      .send({ body: 'Worked, thanks!', kind: 'customer' })
      .expect(201);
    expect(back.body.status).toBe('open');

    const resolved = await agent.patch(`/api/v1/support/tickets/${id}/status`).send({ status: 'resolved' }).expect(200);
    expect(resolved.body.status).toBe('resolved');
    expect(resolved.body.resolvedAt).toBeTruthy();
    // status change is recorded in the thread as a system note
    expect(resolved.body.messages.at(-1)).toMatchObject({ authorType: 'system', isInternal: true });

    const stats = await agent.get('/api/v1/support/tickets/stats').expect(200);
    expect(stats.body).toMatchObject({ resolvedWeek: 1, open: 0 });
    expect(stats.body.avgFirstResponseMinutes).toBe(0);
  });

  test('assignment: agents can take unassigned tickets but not assign others', async () => {
    const agent = await actingAs('support-agent');
    const other = await createUser('support-agent');
    const t = await agent
      .post('/api/v1/support/tickets')
      .send({ contact, subject: 'Delivery late', message: 'Where is my order?' })
      .expect(201);

    await agent.patch(`/api/v1/support/tickets/${t.body.id}/assignee`).send({ assigneeId: other.id }).expect(403);
    const taken = await agent
      .patch(`/api/v1/support/tickets/${t.body.id}/assignee`)
      .send({ assigneeId: agent.user.id })
      .expect(200);
    expect(taken.body).toMatchObject({ status: 'open', assignee: { id: agent.user.id } });
    expect(taken.body.messages.at(-1).body).toMatch(/took this ticket/);

    const ops = await actingAs('operations-manager');
    await ops.patch(`/api/v1/support/tickets/${t.body.id}/assignee`).send({ assigneeId: other.id }).expect(200);
    const sales = await createUser('sales-executive'); // no support access
    await ops.patch(`/api/v1/support/tickets/${t.body.id}/assignee`).send({ assigneeId: sales.id }).expect(400);
  });

  test('queue filters, priority sort and search', async () => {
    const agent = await actingAs('support-agent');
    await agent
      .post('/api/v1/support/tickets')
      .send({ contact, subject: 'Low one', message: 'm', priority: 'low' })
      .expect(201);
    const urgent = await agent
      .post('/api/v1/support/tickets')
      .send({ contact, subject: 'Unit sparking', message: 'm', priority: 'urgent' })
      .expect(201);
    await agent
      .post('/api/v1/support/tickets')
      .send({
        contact: { firstName: 'Zed', email: 'zed@test.local' },
        subject: 'Invoice copy',
        message: 'm',
        category: 'billing',
      })
      .expect(201);

    const sorted = await agent.get('/api/v1/support/tickets?sortBy=priority:desc').expect(200);
    expect(sorted.body.results[0].id).toBe(urgent.body.id);
    expect((await agent.get('/api/v1/support/tickets?category=billing').expect(200)).body.totalResults).toBe(1);
    expect((await agent.get('/api/v1/support/tickets?priority=urgent,high').expect(200)).body.totalResults).toBe(1);
    await agent.get('/api/v1/support/tickets?priority=urgent,nope').expect(400);
    expect((await agent.get('/api/v1/support/tickets?search=tck-2').expect(200)).body.results[0].id).toBe(urgent.body.id);
    expect((await agent.get('/api/v1/support/tickets?search=zed').expect(200)).body.totalResults).toBe(1);
    expect(
      (await agent.get('/api/v1/support/tickets?status=open&assigneeId=unassigned').expect(200)).body.totalResults
    ).toBe(3);
  });

  test('permissions', async () => {
    const exec = await actingAs('sales-executive');
    await exec.get('/api/v1/support/tickets').expect(403);
    const agent = await actingAs('support-agent');
    const t = await agent.post('/api/v1/support/tickets').send({ contact, subject: 'Hello', message: 'm' }).expect(201);
    await agent.delete(`/api/v1/support/tickets/${t.body.id}`).expect(403);
  });

  test('website support form', async () => {
    const res = await request(app)
      .post('/api/v1/public/support-tickets')
      .send({
        firstName: 'Nora',
        email: 'nora@test.local',
        subject: 'Warranty claim',
        message: 'My unit stopped working.',
        category: 'warranty',
        orderNumber: 'KH-1001',
      })
      .expect(201);
    expect(res.body.reference).toBe('TCK-0001');
    const agent = await actingAs('support-agent');
    const list = await agent.get('/api/v1/support/tickets').expect(200);
    expect(list.body.results[0]).toMatchObject({ channel: 'web', status: 'new', category: 'warranty' });
    const detail = await agent.get(`/api/v1/support/tickets/${list.body.results[0].id}`).expect(200);
    expect(detail.body.messages[0].body).toMatch(/Order number: KH-1001/);
  });
});
