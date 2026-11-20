const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Brand, Product, Deal, Lead, Contact, Inquiry, ActivityLog } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const sent = (template) => outbox.filter((m) => m.template === template);
const CUSTOMER = { firstName: 'Nadia', lastName: 'Shah', email: 'nadia@smile.test', organizationName: 'Smile Dental' };

const addProduct = async () => {
  const brand = await Brand.findOne({ where: { slug: 'airguard' } });
  return Product.create({
    brandId: brand.id,
    sku: 'XP',
    slug: 'airguard-xp',
    name: 'AirGuard XP',
    productType: 'dental-technology',
    status: 'published',
    price: 4200,
  });
};

describe('Deals', () => {
  test('reps own what they add and only see their own; managers see and reassign everything', async () => {
    const manager = await actingAs('sales-manager');
    const rep = await actingAs('sales-executive');
    const other = await actingAs('sales-executive');

    const created = (
      await rep
        .post('/api/v1/deals')
        .send({
          contact: CUSTOMER,
          brand: 'airguard',
          items: [
            { name: 'AirGuard XP', sku: 'XP', quantity: 2, unitPrice: 4200 },
            { name: 'Install', quantity: 1, unitPrice: 350.5 },
          ],
          nextStep: 'Call Dr. Shah',
          nextStepAt: new Date(Date.now() - 3600e3).toISOString(),
        })
        .expect(201)
    ).body;
    expect(created).toMatchObject({
      reference: 'DEAL-0001',
      title: 'Smile Dental · AirGuard',
      stage: 'new',
      source: 'manual',
      value: 8750.5,
      currency: 'USD',
      probability: 10,
      isOpen: true,
      overdue: true,
      owner: { id: rep.user.id },
    });
    expect(created.items.map((i) => i.lineTotal)).toEqual([8400, 350.5]);

    // giving it to someone else needs sales:assign
    await rep.post('/api/v1/deals').send({ contact: CUSTOMER, ownerId: other.user.id }).expect(403);
    await rep.patch(`/api/v1/deals/${created.id}`).send({ ownerId: other.user.id }).expect(403);

    // the other rep can't see it at all
    await other.get(`/api/v1/deals/${created.id}`).expect(404);
    expect((await other.get('/api/v1/deals').expect(200)).body.totalResults).toBe(0);
    expect((await rep.get('/api/v1/deals?search=smile').expect(200)).body.totalResults).toBe(1);

    // the manager reassigns: the new owner is emailed
    const moved = (await manager.patch(`/api/v1/deals/${created.id}`).send({ ownerId: other.user.id }).expect(200)).body;
    expect(moved.owner.id).toBe(other.user.id);
    expect(sent('assignedToYou').map((m) => m.to)).toEqual([other.user.email]);
    expect(sent('assignedToYou')[0].html).toContain('DEAL-0001');
    await rep.get(`/api/v1/deals/${created.id}`).expect(404);
    expect((await ActivityLog.findOne({ where: { action: 'deal.assigned' } })).description).toMatch(/assigned deal DEAL-0001/);

    // a manager can't hand a deal to someone without pipeline access
    const marketer = await createUser('marketing');
    await manager.patch(`/api/v1/deals/${created.id}`).send({ ownerId: marketer.id }).expect(400);
  });

  test('stages: lost needs a reason, reopen, win; stats follow', async () => {
    const manager = await actingAs('sales-manager');
    const deal = (await manager.post('/api/v1/deals').send({ contact: CUSTOMER, brand: 'airguard', value: 9000 }).expect(201)).body;
    expect(deal.value).toBe(9000);

    const stage = (body) => manager.post(`/api/v1/deals/${deal.id}/stage`).send(body);
    expect((await stage({ stage: 'proposal_sent' }).expect(200)).body).toMatchObject({ stage: 'proposal_sent', probability: 60 });
    await stage({ stage: 'lost' }).expect(400);
    const lost = (await stage({ stage: 'lost', lostReason: 'price', lostNote: 'Too expensive this year' }).expect(200)).body;
    expect(lost).toMatchObject({ stage: 'lost', lostReason: 'price', isOpen: false });
    expect(lost.closedAt).toBeTruthy();

    const reopened = (await stage({ stage: 'negotiation' }).expect(200)).body;
    expect(reopened).toMatchObject({ stage: 'negotiation', lostReason: null, closedAt: null });
    expect(await ActivityLog.count({ where: { action: 'deal.reopened' } })).toBe(1);

    let stats = (await manager.get('/api/v1/deals/stats').expect(200)).body;
    expect(stats.open).toEqual({ count: 1, value: 9000, weighted: 7200 });
    expect(stats.byStage.negotiation).toMatchObject({ count: 1, value: 9000 });

    await stage({ stage: 'won' }).expect(200);
    stats = (await manager.get('/api/v1/deals/stats').expect(200)).body;
    expect(stats.open.count).toBe(0);
    expect(stats.wonMonth).toMatchObject({ count: 1, value: 9000, team: { count: 1, value: 9000 }, website: { count: 0 } });
    expect(stats.winRate).toBe(100);

    expect((await manager.get('/api/v1/deals?status=won').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/deals?status=open').expect(200)).body.totalResults).toBe(0);
  });

  test('convert an inquiry into a deal (once); create an order from a deal wins it', async () => {
    const manager = await actingAs('sales-manager');
    await request(app)
      .post('/api/v1/public/inquiries')
      .send({ inbox: 'orders', firstName: 'Omar', email: 'omar@clinic.test', subject: 'Bulk filters', message: 'Price for 10?' })
      .expect(201);
    const inquiry = (await Inquiry.findOne()).toJSON();
    expect(await Deal.count()).toBe(0); // the orders inbox doesn't open deals

    const deal = (await manager.post('/api/v1/deals').send({ inquiryId: inquiry.id, brand: 'airguard' }).expect(201)).body;
    expect(deal).toMatchObject({
      title: 'Bulk filters',
      stage: 'qualified',
      contact: { email: 'omar@clinic.test' },
      inquiry: { id: inquiry.id, reference: inquiry.reference },
    });
    await manager.post('/api/v1/deals').send({ inquiryId: inquiry.id }).expect(409);

    const order = (
      await manager
        .post('/api/v1/orders')
        .send({ dealId: deal.id, items: [{ name: 'Filter pack', brand: 'airguard', quantity: 10, unitPrice: 40 }] })
        .expect(201)
    ).body;
    expect(order.contact.id).toBe(deal.contact.id); // the deal's customer by default
    const won = (await manager.get(`/api/v1/deals/${deal.id}`).expect(200)).body;
    expect(won).toMatchObject({ stage: 'won', order: { id: order.id, reference: order.reference } });

    // reps can't order against someone else's deal
    const rep = await actingAs('sales-executive');
    await rep
      .post('/api/v1/orders')
      .send({ dealId: deal.id, items: [{ name: 'Filter pack', quantity: 1, unitPrice: 40 }] })
      .expect(404);
  });
});

describe('Deals from the website', () => {
  test('a website inquiry in a sales inbox opens a deal for the inquiry assignee; repeats join the open deal', async () => {
    const manager = await actingAs('sales-manager');
    const rep = await createUser('sales-executive');
    await manager.patch('/api/v1/inquiries/inboxes/product').send({ memberIds: [rep.id] }).expect(200);
    await addProduct();

    const ask = (subject, overrides = {}) =>
      request(app)
        .post('/api/v1/public/inquiries')
        .send({
          inbox: 'product',
          firstName: 'Amina',
          email: 'amina@clinic.test',
          organization: 'Bright Smiles',
          brand: 'airguard',
          productName: 'airguard xp',
          subject,
          message: 'How much?',
          ...overrides,
        })
        .expect(201);

    await ask('Price for XP');
    const first = await Inquiry.findOne();
    const deals = await Deal.findAll({ include: ['items'] });
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({ title: 'Price for XP', stage: 'new', source: 'website', ownerId: rep.id, inquiryId: first.id });
    expect(deals[0].items.map((i) => [i.name, Number(i.unitPrice)])).toEqual([['AirGuard XP', 4200]]);
    expect(Number(deals[0].value)).toBe(4200);
    // the rep heard about the inquiry once, not again for its deal
    expect(sent('assignedToYou')).toHaveLength(1);
    expect((await ActivityLog.findOne({ where: { action: 'deal.received' } })).actorName).toBe('Website');

    await ask('Follow-up question');
    expect(await Deal.count()).toBe(1);
    await ask('King Hydrogen too', { brand: 'king-hydrogen', productName: null });
    expect(await Deal.count()).toBe(2);

    // switching the inbox setting off stops it
    await manager.patch('/api/v1/inquiries/inboxes/product').send({ createsDeals: false }).expect(200);
    await ask('Arcane Herb', { brand: 'arcane-herb' });
    expect(await Deal.count()).toBe(2);
  });

  test('website demo requests open deals at Demo scheduled, shared out to reps in turn', async () => {
    const [a, b] = [await createUser('sales-executive'), await createUser('sales-executive')];
    await createUser('sales-manager'); // managers aren't in the rotation
    const demo = (email, brand = 'airguard') =>
      request(app).post('/api/v1/public/demo-requests').send({ firstName: 'Sara', email, brand }).expect(201);

    await demo('one@clinic.test');
    await demo('two@clinic.test');
    await demo('three@clinic.test');
    const deals = await Deal.findAll({ order: [['number', 'ASC']] });
    expect(deals.map((d) => d.stage)).toEqual(['demo_scheduled', 'demo_scheduled', 'demo_scheduled']);
    const pair = [a.id, b.id].sort();
    expect(deals.map((d) => d.ownerId)).toEqual([pair[0], pair[1], pair[0]]);
    expect(deals[0].bookingId).toBeTruthy();
    expect(sent('assignedToYou')).toHaveLength(3);

    // an open "New" deal moves forward instead of a second deal opening
    const contact = await Contact.findOne({ where: { email: 'one@clinic.test' } });
    await deals[0].update({ stage: 'new' });
    await demo('one@clinic.test');
    expect(await Deal.count()).toBe(3);
    expect((await deals[0].reload()).stage).toBe('demo_scheduled');
    expect(contact).toBeTruthy();
  });

  test('website purchases win the open deal for that brand, or arrive as won deals', async () => {
    const SECRET = 'orders-secret-for-tests-123';
    config.orders.webhookSecret = SECRET;
    try {
      const manager = await actingAs('sales-manager');
      const open = (
        await manager
          .post('/api/v1/deals')
          .send({ contact: { firstName: 'Sara', email: 'sara@mail.test' }, brand: 'king-hydrogen', value: 900 })
          .expect(201)
      ).body;

      const order = (
        await request(app)
          .post(`/api/v1/public/orders?token=${SECRET}`)
          .send({
            externalRef: 'KH-1',
            customer: { firstName: 'Sara', email: 'Sara@Mail.test' },
            items: [
              { name: 'SimpleStill', brand: 'king-hydrogen', sku: '46998DP', quantity: 1, unitPrice: 1100 },
              { name: 'Herbal Tea', brand: 'arcane-herb', sku: 'T03', quantity: 2, unitPrice: 26.95 },
            ],
            status: 'confirmed',
          })
          .expect(201)
      ).body;

      const won = (await manager.get(`/api/v1/deals/${open.id}`).expect(200)).body;
      expect(won).toMatchObject({ stage: 'won', wonOnline: true, value: 1100, order: { id: order.id } });
      expect(won.items.map((i) => i.name)).toEqual(['SimpleStill']);

      const tea = (await manager.get('/api/v1/deals?brand=arcane-herb').expect(200)).body.results;
      expect(tea).toHaveLength(1);
      expect(tea[0]).toMatchObject({ stage: 'won', wonOnline: true, value: 53.9, owner: null, source: 'website' });
      expect(tea[0].title).toBe(`Website order ${order.reference} · Arcane Herb`);

      const stats = (await manager.get('/api/v1/deals/stats').expect(200)).body;
      expect(stats.wonMonth.website).toEqual({ count: 2, value: 1153.9 });
      expect(stats.winRate).toBeNull(); // only website sales: nothing the team worked
    } finally {
      config.orders.webhookSecret = '';
    }
  });
});

describe('Leads', () => {
  test('marketing adds leads and sends qualified ones to sales', async () => {
    const marketer = await actingAs('marketing');
    const rep = await createUser('sales-executive');
    await marketer.get('/api/v1/deals').expect(403); // marketing doesn't see the pipeline

    const lead = (
      await marketer
        .post('/api/v1/leads')
        .send({ contact: CUSTOMER, brand: 'airguard', interest: 'XP for 3 operatories', source: 'event' })
        .expect(201)
    ).body;
    expect(lead).toMatchObject({ reference: 'LEAD-0001', status: 'new', owner: { id: marketer.user.id } });
    await marketer.post('/api/v1/leads').send({ contactId: lead.contact.id }).expect(409);

    const contacted = (await marketer.patch(`/api/v1/leads/${lead.id}`).send({ status: 'contacted' }).expect(200)).body;
    expect(contacted.lastContactedAt).toBeTruthy();
    await marketer.patch(`/api/v1/leads/${lead.id}`).send({ status: 'converted' }).expect(400);

    // only qualified leads go to sales
    const early = await marketer.post(`/api/v1/leads/${lead.id}/convert`).send({}).expect(400);
    expect(early.body.message).toBe('Mark the lead qualified before sending it to sales');
    await marketer.patch(`/api/v1/leads/${lead.id}`).send({ status: 'qualified' }).expect(200);
    const { body } = await marketer.post(`/api/v1/leads/${lead.id}/convert`).send({ value: 12600 }).expect(201);
    expect(body.lead).toMatchObject({ status: 'converted', deal: { id: body.deal.id } });
    expect(body.deal).toMatchObject({
      stage: 'qualified',
      source: 'marketing',
      value: 12600,
      title: 'XP for 3 operatories · Smile Dental',
      owner: { id: rep.id },
      lead: { id: lead.id },
    });
    expect(sent('assignedToYou').map((m) => m.to)).toEqual([rep.email]);
    await marketer.post(`/api/v1/leads/${lead.id}/convert`).send({}).expect(400);

    expect((await marketer.get('/api/v1/leads?status=open').expect(200)).body.totalResults).toBe(0);
    expect((await marketer.get('/api/v1/leads/stats').expect(200)).body).toMatchObject({ convertedMonth: 1, open: 0 });
    expect(await Lead.count()).toBe(1);

    // sales reps can't touch leads
    const repApi = await actingAs('sales-executive');
    await repApi.get('/api/v1/leads').expect(403);
  });
});

describe('Several customers on one deal or lead', () => {
  test('a deal for two partners: both searchable, the website joins it for either, the list can be reordered', async () => {
    const manager = await actingAs('sales-manager');
    const partner = await Contact.create({ firstName: 'Omar', lastName: 'Khan', email: 'omar@smile.test' });
    const deal = (
      await manager
        .post('/api/v1/deals')
        .send({ customers: [{ contact: CUSTOMER }, { contactId: partner.id }, { contactId: partner.id }], brand: 'airguard' })
        .expect(201)
    ).body;
    expect(deal.contacts.map((c) => c.email)).toEqual(['nadia@smile.test', 'omar@smile.test']); // duplicates dropped
    expect(deal.contact.email).toBe('nadia@smile.test'); // the first is the main contact
    expect(deal.title).toBe('Smile Dental · AirGuard');

    expect((await manager.get('/api/v1/deals?search=omar').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get(`/api/v1/deals?contactId=${partner.id}`).expect(200)).body.totalResults).toBe(1);

    // a website inquiry from the second partner joins the open deal
    await request(app)
      .post('/api/v1/public/inquiries')
      .send({ inbox: 'product', firstName: 'Omar', email: 'omar@smile.test', brand: 'airguard', subject: 'Any update?', message: 'Any news on the quote for both clinics?' })
      .expect(201);
    expect(await Deal.count()).toBe(1);

    const swapped = (await manager.patch(`/api/v1/deals/${deal.id}`).send({ customers: [{ contactId: partner.id }, { contactId: deal.contact.id }] }).expect(200)).body;
    expect(swapped.contact.id).toBe(partner.id);
    expect(swapped.contacts.map((c) => c.firstName)).toEqual(['Omar', 'Nadia']);
    expect((await ActivityLog.findOne({ where: { action: 'deal.updated' }, order: [['createdAt', 'DESC']] })).metadata.changes.customers).toEqual([
      'Nadia Shah, Omar Khan',
      'Omar Khan, Nadia Shah',
    ]);
    await manager.patch(`/api/v1/deals/${deal.id}`).send({ customers: [] }).expect(400);
  });

  test('a lead with two people: either one blocks a duplicate lead; both go to the deal', async () => {
    const marketer = await actingAs('marketing');
    await createUser('sales-executive');
    const lead = (
      await marketer
        .post('/api/v1/leads')
        .send({ customers: [{ contact: CUSTOMER }, { contact: { firstName: 'Omar', email: 'omar@smile.test' } }], interest: 'Two clinics' })
        .expect(201)
    ).body;
    expect(lead.contacts.map((c) => c.firstName)).toEqual(['Nadia', 'Omar']);
    const omar = lead.contacts[1];
    const clash = await marketer.post('/api/v1/leads').send({ contactId: omar.id }).expect(409);
    expect(clash.body.message).toBe('LEAD-0001 is already open for Omar');

    await marketer.patch(`/api/v1/leads/${lead.id}`).send({ status: 'qualified' }).expect(200);
    const { body } = await marketer.post(`/api/v1/leads/${lead.id}/convert`).send({}).expect(201);
    expect(body.deal.contacts.map((c) => c.firstName)).toEqual(['Nadia', 'Omar']);
  });

  test('a website demo request with several customers puts all of them on the deal', async () => {
    const manager = await actingAs('sales-manager');
    const other = await Contact.create({ firstName: 'Ali', email: 'ali@clinic.test' });
    const booking = (
      await manager
        .post('/api/v1/bookings')
        .send({ members: [{ contact: { firstName: 'Sara', email: 'sara@clinic.test' } }, { contactId: other.id }], brand: 'airguard', type: 'virtual', source: 'phone' })
        .expect(201)
    ).body;
    const deal = (await manager.post('/api/v1/deals').send({ bookingId: booking.id }).expect(201)).body;
    expect(deal.stage).toBe('demo_scheduled');
    expect(deal.contacts.map((c) => c.firstName)).toEqual(['Sara', 'Ali']);
  });
});

describe('Multi-select actions', () => {
  test('delete several leads at once; deals they became stay', async () => {
    const marketer = await actingAs('marketing');
    await createUser('sales-executive');
    const make = async (email) => (await marketer.post('/api/v1/leads').send({ contact: { firstName: 'L', email } }).expect(201)).body;
    const [a, b, c] = [await make('a@x.test'), await make('b@x.test'), await make('c@x.test')];
    await marketer.patch(`/api/v1/leads/${a.id}`).send({ status: 'qualified' }).expect(200);
    const { body } = await marketer.post(`/api/v1/leads/${a.id}/convert`).send({}).expect(201);

    const res = await marketer.post('/api/v1/leads/bulk-delete').send({ ids: [a.id, b.id] }).expect(200);
    expect(res.body).toEqual({ deleted: 2 });
    expect((await Lead.findAll()).map((l) => l.id)).toEqual([c.id]);
    expect((await Deal.findByPk(body.deal.id)).leadId).toBeNull();
    expect((await ActivityLog.findOne({ where: { action: 'lead.deleted' } })).description).toBe('deleted 2 leads');

    const rep = await actingAs('sales-executive');
    await rep.post('/api/v1/leads/bulk-delete').send({ ids: [c.id] }).expect(403);
  });

  test('newsletter: export only the selected subscribers, and erase several at once', async () => {
    const manager = await actingAs('super-admin');
    const add = async (email) => (await manager.post('/api/v1/newsletter/subscribers').send({ email }).expect(201)).body;
    const [a, b] = [await add('one@x.test'), await add('two@x.test'), await add('three@x.test')];
    const csv = await manager.get(`/api/v1/newsletter/subscribers/export?ids=${a.id},${b.id}`).expect(200);
    const lines = csv.text.trim().split('\r\n');
    expect(lines).toHaveLength(3); // header + 2
    expect(csv.text).not.toContain('three@x.test');
    await manager.get('/api/v1/newsletter/subscribers/export?ids=nope').expect(400);

    expect((await manager.post('/api/v1/newsletter/subscribers/bulk-delete').send({ ids: [a.id, b.id] }).expect(200)).body).toEqual({ deleted: 2 });
    expect((await manager.get('/api/v1/newsletter/subscribers').expect(200)).body.totalResults).toBe(1);
  });
});
