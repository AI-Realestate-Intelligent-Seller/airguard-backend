const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { ActivityLog, Contact } = require('../../src/models');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();
const newContact = { firstName: 'Amina', lastName: 'Raza', email: 'amina@clinic.test', organizationName: 'Smile Dental' };

describe('Demo bookings', () => {
  test('create → schedule → complete, with reference, contact and audit trail', async () => {
    const manager = await actingAs('sales-manager');
    const created = await manager
      .post('/api/v1/bookings')
      .send({ contact: newContact, brand: 'airguard', productName: 'AirGuard XP', type: 'in_person' })
      .expect(201);
    expect(created.body).toMatchObject({ status: 'requested', reference: 'DEM-0001', brand: 'airguard' });
    expect(created.body.contact).toMatchObject({ email: 'amina@clinic.test', organization: { name: 'Smile Dental' } });

    // same email reuses the contact
    const second = await manager
      .post('/api/v1/bookings')
      .send({ contact: { ...newContact, firstName: 'A' }, brand: 'king-hydrogen' })
      .expect(201);
    expect(second.body.contact.id).toBe(created.body.contact.id);
    expect(second.body.reference).toBe('DEM-0002');

    const scheduled = await manager
      .post(`/api/v1/bookings/${created.body.id}/schedule`)
      .send({ scheduledAt: inDays(2), ownerId: manager.user.id, location: 'Clinic, Lahore' })
      .expect(200);
    expect(scheduled.body).toMatchObject({ status: 'scheduled', owner: { id: manager.user.id } });

    const done = await manager
      .post(`/api/v1/bookings/${created.body.id}/transition`)
      .send({ action: 'complete', outcome: 'Wants a quote for 3 units' })
      .expect(200);
    expect(done.body).toMatchObject({ status: 'completed', outcome: 'Wants a quote for 3 units' });
    expect(done.body.completedAt).toBeTruthy();

    // completed demos can't be cancelled or rescheduled
    await manager.post(`/api/v1/bookings/${created.body.id}/transition`).send({ action: 'cancel' }).expect(400);
    await manager
      .post(`/api/v1/bookings/${created.body.id}/schedule`)
      .send({ scheduledAt: inDays(3) })
      .expect(400);

    const timeline = await manager.get(`/api/v1/bookings/${created.body.id}/activity`).expect(200);
    expect(timeline.body.results.map((r) => r.action)).toEqual([
      'booking.completed',
      'booking.scheduled',
      'booking.created',
    ]);
  });

  test('list filters, search by reference and stats', async () => {
    const manager = await actingAs('sales-manager');
    const a = await manager
      .post('/api/v1/bookings')
      .send({ contact: newContact, brand: 'airguard', scheduledAt: inDays(1), ownerId: manager.user.id })
      .expect(201);
    await manager
      .post('/api/v1/bookings')
      .send({ contact: { firstName: 'Bilal', email: 'bilal@test.local' }, brand: 'arcane-herb' })
      .expect(201);

    expect((await manager.get('/api/v1/bookings?status=requested').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/bookings?ownerId=me').expect(200)).body.results[0].id).toBe(a.body.id);
    expect((await manager.get('/api/v1/bookings?ownerId=unassigned').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/bookings?search=dem-1').expect(200)).body.results[0].id).toBe(a.body.id);
    expect((await manager.get('/api/v1/bookings?search=smile').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/bookings?search=bilal').expect(200)).body.totalResults).toBe(1);

    const stats = await manager.get('/api/v1/bookings/stats').expect(200);
    expect(stats.body).toMatchObject({ awaiting: 1, upcoming: 1, mine: 1 });

    const agenda = await manager.get(`/api/v1/bookings/agenda?from=${inDays(0)}&to=${inDays(7)}`).expect(200);
    expect(agenda.body).toHaveLength(1);
  });

  test('assignment rules: executives can claim, only demos:assign can assign others', async () => {
    const exec = await actingAs('sales-executive');
    const other = await createUser('sales-executive');
    const support = await createUser('analyst'); // demos:read only… analysts can be owners? they have demos:read
    const booking = await exec.post('/api/v1/bookings').send({ contact: newContact, brand: 'airguard' }).expect(201);

    await exec.patch(`/api/v1/bookings/${booking.body.id}/owner`).send({ ownerId: other.id }).expect(403);
    const claimed = await exec
      .patch(`/api/v1/bookings/${booking.body.id}/owner`)
      .send({ ownerId: exec.user.id })
      .expect(200);
    expect(claimed.body.owner.id).toBe(exec.user.id);

    const manager = await actingAs('sales-manager');
    await manager.patch(`/api/v1/bookings/${booking.body.id}/owner`).send({ ownerId: other.id }).expect(200);
    // product managers have no demos access → can't own one
    const pm = await createUser('product-manager');
    await manager.patch(`/api/v1/bookings/${booking.body.id}/owner`).send({ ownerId: pm.id }).expect(400);
    expect(support).toBeTruthy();
  });

  test('permissions: product managers cannot see demos; executives cannot delete', async () => {
    const pm = await actingAs('product-manager');
    await pm.get('/api/v1/bookings').expect(403);
    const exec = await actingAs('sales-executive');
    const b = await exec.post('/api/v1/bookings').send({ contact: newContact, brand: 'airguard' }).expect(201);
    await exec.delete(`/api/v1/bookings/${b.body.id}`).expect(403);
    const ops = await actingAs('operations-manager');
    await ops.delete(`/api/v1/bookings/${b.body.id}`).expect(204);
  });

  test('cancel and reopen', async () => {
    const manager = await actingAs('sales-manager');
    const b = await manager
      .post('/api/v1/bookings')
      .send({ contact: newContact, brand: 'airguard', scheduledAt: inDays(1) })
      .expect(201);
    const cancelled = await manager
      .post(`/api/v1/bookings/${b.body.id}/transition`)
      .send({ action: 'cancel', reason: 'Clinic closed' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelReason: 'Clinic closed' });
    const reopened = await manager.post(`/api/v1/bookings/${b.body.id}/transition`).send({ action: 'reopen' }).expect(200);
    expect(reopened.body).toMatchObject({ status: 'requested', scheduledAt: null });
  });
});

describe('Public demo request', () => {
  test('website request creates a contact and a requested booking', async () => {
    const res = await request(app)
      .post('/api/v1/public/demo-requests')
      .send({
        firstName: 'Sara',
        email: 'SARA@Clinic.test',
        organization: 'Bright Smiles',
        brand: 'airguard',
        productName: 'AirGuard MP',
        message: 'Two operatories',
      })
      .expect(201);
    expect(res.body.reference).toBe('DEM-0001');
    const contact = await Contact.findOne({ where: { email: 'sara@clinic.test' } });
    expect(contact.source).toBe('website');
    const log = await ActivityLog.findOne({ where: { action: 'booking.requested' } });
    expect(log.actorName).toBe('Website');
  });

  test('validation and honeypot', async () => {
    await request(app)
      .post('/api/v1/public/demo-requests')
      .send({ firstName: 'X', email: 'bad', brand: 'airguard' })
      .expect(400);
    await request(app)
      .post('/api/v1/public/demo-requests')
      .send({ firstName: 'X', email: 'x@test.local', brand: 'nope' })
      .expect(400);
    await request(app)
      .post('/api/v1/public/demo-requests')
      .send({ firstName: 'Bot', email: 'bot@test.local', brand: 'airguard', website: 'http://spam' })
      .expect(202);
    expect(await Contact.count()).toBe(0);
  });
});

describe('Demo members (customers + staff)', () => {
  const { outbox } = require('../../src/services/email.service');
  const { Contact } = require('../../src/models');
  const sentTo = (template) =>
    outbox
      .filter((m) => m.template === template)
      .map((m) => m.to)
      .sort();
  const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();

  beforeEach(() => {
    outbox.length = 0;
  });

  test('several customers and staff; everyone with an email is invited, rescheduled and told about a cancellation', async () => {
    const manager = await actingAs('sales-manager');
    const engineer = await createUser('product-manager'); // staff can join without demo access
    const existing = await Contact.create({ firstName: 'Omar', lastName: 'Ali', email: 'omar@clinic.test' });

    const created = await manager
      .post('/api/v1/bookings')
      .send({
        brand: 'airguard',
        members: [
          { contact: { firstName: 'Hina', email: 'hina@clinic.test' } },
          { contactId: existing.id },
          { userId: engineer.id },
          { contactId: existing.id },
        ],
        scheduledAt: inDays(2),
        notifyCustomer: true,
      })
      .expect(201);
    expect(created.body.members.map((m) => m.kind)).toEqual(['customer', 'customer', 'staff']); // duplicate dropped
    expect(created.body.contact.firstName).toBe('Hina'); // first customer is the main contact
    expect(sentTo('demoScheduled')).toEqual(['hina@clinic.test', 'omar@clinic.test', engineer.email].sort());
    const staffCopy = outbox.find((m) => m.to === engineer.email);
    expect(staffCopy.html).toContain("You're on the AirGuard team");
    expect(outbox.find((m) => m.to === 'omar@clinic.test').html).toContain('Hi Omar');

    const id = created.body.id;
    outbox.length = 0;
    await manager
      .post(`/api/v1/bookings/${id}/schedule`)
      .send({ scheduledAt: inDays(3) })
      .expect(200);
    expect(sentTo('demoScheduled')).toHaveLength(3);
    expect(outbox[0].subject).toMatch(/rescheduled/);

    // change members: drop Hina, add a new customer → only the newcomer is invited; main contact moves to Omar
    outbox.length = 0;
    const updated = await manager
      .put(`/api/v1/bookings/${id}/members`)
      .send({
        members: [
          { contactId: existing.id },
          { userId: engineer.id },
          { contact: { firstName: 'Sana', email: 'sana@clinic.test' } },
        ],
      })
      .expect(200);
    expect(updated.body).toMatchObject({ emailed: 1, contact: { id: existing.id } });
    expect(sentTo('demoScheduled')).toEqual(['sana@clinic.test']);
    const history = await manager.get(`/api/v1/bookings/${id}/activity`).expect(200);
    expect(history.body.results.some((r) => r.metadata?.changes?.members)).toBe(true);

    outbox.length = 0;
    await manager.post(`/api/v1/bookings/${id}/transition`).send({ action: 'cancel', reason: 'Clinic closed' }).expect(200);
    expect(sentTo('demoCancelled')).toEqual(['omar@clinic.test', 'sana@clinic.test', engineer.email].sort());
  });

  test('rules: at least one customer, no inactive staff, legacy single contact still works', async () => {
    const manager = await actingAs('sales-manager');
    const staff = await createUser('sales-executive');
    await manager
      .post('/api/v1/bookings')
      .send({ brand: 'airguard', members: [{ userId: staff.id }] })
      .expect(400);
    await manager.post('/api/v1/bookings').send({ brand: 'airguard', members: [] }).expect(400);
    const gone = await createUser('sales-executive', { isActive: false });
    await manager
      .post('/api/v1/bookings')
      .send({ brand: 'airguard', members: [{ contact: { firstName: 'A', phone: '1' } }, { userId: gone.id }] })
      .expect(400);

    const legacy = await manager
      .post('/api/v1/bookings')
      .send({ brand: 'airguard', contact: { firstName: 'Old', email: 'old@x.test' } })
      .expect(201);
    expect(legacy.body.members).toEqual([
      expect.objectContaining({ kind: 'customer', contact: expect.objectContaining({ email: 'old@x.test' }) }),
    ]);
    await manager
      .post('/api/v1/bookings')
      .send({ brand: 'airguard', contact: { firstName: 'X' }, members: [{ userId: staff.id }] })
      .expect(400); // one way only

    // the website flow creates one customer member; lists include members
    await request(app)
      .post('/api/v1/public/demo-requests')
      .send({ firstName: 'Web', email: 'web@x.test', brand: 'airguard' })
      .expect(201);
    const list = await manager.get('/api/v1/bookings').expect(200);
    expect(list.body.results.every((b) => b.members.length === 1)).toBe(true);
  });
  test('team members invited by email (no CRM account) get the invitation and the cancellation', async () => {
    const manager = await actingAs('sales-manager');
    const colleague = await createUser('sales-executive');
    const customer = await Contact.create({ firstName: 'Omar', email: 'omar@clinic.test' });

    const created = await manager
      .post('/api/v1/bookings')
      .send({
        brand: 'airguard',
        location: 'https://meet.example.com/abc',
        type: 'virtual',
        members: [
          { contactId: customer.id },
          { guest: { email: 'Bilal@AirGuard.test', name: 'Bilal Ahmed' } },
          { guest: { email: 'bilal@airguard.test' } }, // same address twice → once
          { guest: { email: colleague.email.toUpperCase() } }, // a CRM user's address → added as that user
        ],
        scheduledAt: inDays(2),
        notifyCustomer: true,
      })
      .expect(201);
    expect(created.body.members.map((m) => m.kind)).toEqual(['customer', 'guest', 'staff']);
    expect(created.body.members[1].guest).toEqual({
      name: 'Bilal Ahmed',
      firstName: 'Bilal',
      lastName: 'Ahmed',
      email: 'bilal@airguard.test',
    });
    expect(created.body.members[2].user.id).toBe(colleague.id);
    expect(sentTo('demoScheduled')).toEqual(['bilal@airguard.test', colleague.email, 'omar@clinic.test'].sort());
    const guestCopy = outbox.find((m) => m.to === 'bilal@airguard.test');
    expect(guestCopy.html).toContain('Hi Bilal');
    expect(guestCopy.html).toContain('You were invited by email');
    expect(guestCopy.html).toContain('Join the demo');
    expect(guestCopy.html).toContain('Bilal Ahmed (AirGuard)');

    // add another guest later → only they are invited
    outbox.length = 0;
    const id = created.body.id;
    const updated = await manager
      .put(`/api/v1/bookings/${id}/members`)
      .send({
        members: [
          { contactId: customer.id },
          { guest: { email: 'bilal@airguard.test', name: 'Bilal Ahmed' } },
          { guest: { email: 'zara@partner.test' } },
        ],
      })
      .expect(200);
    expect(updated.body.emailed).toBe(1);
    expect(sentTo('demoScheduled')).toEqual(['zara@partner.test']);
    expect(outbox[0].html).toContain('Hi there');

    outbox.length = 0;
    await manager.post(`/api/v1/bookings/${id}/transition`).send({ action: 'cancel' }).expect(200);
    expect(sentTo('demoCancelled')).toEqual(['bilal@airguard.test', 'omar@clinic.test', 'zara@partner.test']);

    await manager
      .put(`/api/v1/bookings/${id}/members`)
      .send({ members: [{ guest: { email: 'not-an-email' } }, { contactId: customer.id }] })
      .expect(400);
    await manager
      .put(`/api/v1/bookings/${id}/members`)
      .send({ members: [{ guest: { email: 'only@guest.test' } }] })
      .expect(400); // still needs a customer
  });
});
