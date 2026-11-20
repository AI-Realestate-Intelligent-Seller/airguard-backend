const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Proposal, Lead, ActivityLog, Contact } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const proposalService = require('../../src/services/proposal.service');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const sent = (template) => outbox.filter((m) => m.template === template);
const PDF = Buffer.from('%PDF-1.4\n% proposal\n');

const newDeal = async (who, body = {}) =>
  (
    await who
      .post('/api/v1/deals')
      .send({
        customers: [
          { contact: { firstName: 'Nadia', lastName: 'Shah', email: 'nadia@smile.test', organizationName: 'Smile Dental' } },
          { contact: { firstName: 'Omar', email: 'omar@smile.test' } },
          { contact: { firstName: 'Front desk', phone: '+1 312 555 0100' } }, // no email
        ],
        brand: 'airguard',
        stage: 'qualified',
        items: [{ name: 'AirGuard XP', sku: 'XP', quantity: 2, unitPrice: 4200 }],
        ...body,
      })
      .expect(201)
  ).body;

describe('Proposals', () => {
  test('write, attach a file, send now: every customer with an email gets it, the deal moves to Proposal sent', async () => {
    const rep = await actingAs('sales-executive', { firstName: 'Sara', lastName: 'Rep', jobTitle: 'Sales Executive' });
    const deal = await newDeal(rep);

    const file = (await rep.post(`/api/v1/deals/${deal.id}/proposals/files`).attach('file', PDF, 'XP proposal.pdf').expect(201)).body;
    expect(file).toMatchObject({ filename: 'XP proposal.pdf', mimeType: 'application/pdf', size: PDF.length });
    expect(file.data).toBeUndefined();
    await rep.post(`/api/v1/deals/${deal.id}/proposals/files`).attach('file', Buffer.from('MZ'), 'setup.exe').expect(400);

    const proposal = (
      await rep
        .post(`/api/v1/deals/${deal.id}/proposals`)
        .send({ subject: 'Your AirGuard XP proposal', message: 'Hi Nadia,\nAs promised, here is the proposal.', fileIds: [file.id], cc: ['office@smile.test'] })
        .expect(201)
    ).body;
    expect(proposal).toMatchObject({ reference: 'PROP-0001', status: 'sent', sentTo: ['nadia@smile.test', 'omar@smile.test'] });
    expect(proposal.files.map((f) => f.filename)).toEqual(['XP proposal.pdf']);

    const [mail] = sent('dealProposal');
    expect(mail).toMatchObject({ to: ['nadia@smile.test', 'omar@smile.test'], cc: ['office@smile.test'], subject: 'Your AirGuard XP proposal', replyTo: rep.user.email });
    expect(mail.attachments).toEqual([{ filename: 'XP proposal.pdf', contentType: 'application/pdf', size: PDF.length }]);
    expect(mail.html).toContain('As promised, here is the proposal.');
    expect(mail.html).toContain('AirGuard XP');
    expect(mail.html).toContain('Sara Rep');

    const after = (await rep.get(`/api/v1/deals/${deal.id}`).expect(200)).body;
    expect(after.stage).toBe('proposal_sent');
    expect(await ActivityLog.count({ where: { action: 'proposal.sent' } })).toBe(1);

    // the attachment downloads for people who can see the deal, nobody else
    const dl = await rep.get(`/api/v1/deals/${deal.id}/proposals/files/${file.id}`).expect(200);
    expect(dl.headers['content-disposition']).toContain('XP%20proposal.pdf');
    const other = await actingAs('sales-executive');
    await other.get(`/api/v1/deals/${deal.id}/proposals/files/${file.id}`).expect(404);
    await other.get(`/api/v1/deals/${deal.id}/proposals`).expect(404);

    // sent proposals stay on record
    await rep.delete(`/api/v1/deals/${deal.id}/proposals/${proposal.id}`).expect(400);
    expect((await rep.get(`/api/v1/deals/${deal.id}/proposals`).expect(200)).body).toHaveLength(1);
  });

  test('schedule for later: nothing goes out early; the due ones are sent once by the scheduler or the cron', async () => {
    const manager = await actingAs('sales-manager');
    const deal = await newDeal(manager);
    const omar = deal.contacts.find((c) => c.firstName === 'Omar');
    const later = new Date(Date.now() + 2 * 3600e3).toISOString();

    const scheduled = (
      await manager
        .post(`/api/v1/deals/${deal.id}/proposals`)
        .send({ subject: 'Proposal', message: 'Here it is', sendAt: later, recipientIds: [omar.id], includeProducts: false })
        .expect(201)
    ).body;
    expect(scheduled).toMatchObject({ status: 'scheduled', recipientIds: [omar.id] });
    expect(new Date(scheduled.scheduledAt).toISOString()).toBe(later);
    expect(sent('dealProposal')).toHaveLength(0);
    expect(await proposalService.sendDueProposals()).toEqual({ checked: 0, sent: 0, failed: 0 });

    // reschedule, then cancel and schedule again
    const sooner = new Date(Date.now() + 3600e3).toISOString();
    expect((await manager.patch(`/api/v1/deals/${deal.id}/proposals/${scheduled.id}`).send({ sendAt: sooner }).expect(200)).body.status).toBe('scheduled');
    expect((await manager.post(`/api/v1/deals/${deal.id}/proposals/${scheduled.id}/cancel`).expect(200)).body).toMatchObject({ status: 'draft', scheduledAt: null });
    await manager.patch(`/api/v1/deals/${deal.id}/proposals/${scheduled.id}`).send({ sendAt: sooner }).expect(200);

    // time passes
    await Proposal.update({ scheduledAt: new Date(Date.now() - 1000) }, { where: { id: scheduled.id } });
    config.cronSecret = 'cron-secret-for-tests-123';
    try {
      await request(app).post('/api/v1/public/proposals/send-due?token=nope').expect(401);
      const res = await request(app).post('/api/v1/public/proposals/send-due').set('Authorization', 'Bearer cron-secret-for-tests-123').expect(200);
      expect(res.body).toEqual({ checked: 1, sent: 1, failed: 0 });
      expect((await request(app).post('/api/v1/public/proposals/send-due?token=cron-secret-for-tests-123').expect(200)).body.sent).toBe(0);
    } finally {
      config.cronSecret = '';
    }
    expect(sent('dealProposal').map((m) => m.to)).toEqual([['omar@smile.test']]);
    expect(sent('dealProposal')[0].html).not.toContain('AirGuard XP'); // products left out
    const log = await ActivityLog.findOne({ where: { action: 'proposal.sent' } });
    expect(log.actorId).toBe(manager.user.id); // the person who scheduled it
  });

  test('recipients must be on the deal and have an email; a draft can be sent later', async () => {
    const manager = await actingAs('sales-manager');
    const deal = await newDeal(manager);
    const desk = deal.contacts.find((c) => !c.email);
    const stranger = await Contact.create({ firstName: 'Zed', email: 'zed@x.test' });
    const url = `/api/v1/deals/${deal.id}/proposals`;
    await manager.post(url).send({ subject: 'P', message: 'M', recipientIds: [stranger.id] }).expect(400);
    await manager.post(url).send({ subject: 'P', message: 'M', recipientIds: [desk.id] }).expect(400);

    const draft = (await manager.post(url).send({ subject: 'P', message: 'M', draft: true }).expect(201)).body;
    expect(draft.status).toBe('draft');
    expect(sent('dealProposal')).toHaveLength(0);
    expect((await manager.post(`${url}/${draft.id}/send`).expect(200)).body.status).toBe('sent');
  });
});

describe('Lead import and newsletter leads', () => {
  test('CSV rows become leads; bad rows and people with an open lead are skipped and reported', async () => {
    const marketer = await actingAs('marketing');
    await marketer.post('/api/v1/leads').send({ contact: { firstName: 'Existing', email: 'existing@x.test' } }).expect(201);
    const res = await marketer
      .post('/api/v1/leads/import')
      .send({
        source: 'event',
        brand: 'airguard',
        rows: [
          { firstName: 'Ana', lastName: 'Lopez', email: 'ana@clinic.test', organizationName: 'Lopez Dental', brand: 'King Hydrogen', interest: 'SimpleStill' },
          { firstName: 'Ben', phone: '+1 555 0101' },
          { email: 'existing@x.test' },
          { firstName: 'NoContact' },
          { firstName: 'Bad', email: 'not-an-email' },
        ],
      })
      .expect(200);
    expect(res.body).toEqual({
      total: 5,
      created: 2,
      skipped: [
        { row: 3, reason: 'Already on open lead LEAD-0001' },
        { row: 4, reason: 'Needs a name and an email or phone' },
        { row: 5, reason: '"not-an-email" is not a valid email' },
      ],
    });
    const leads = (await marketer.get('/api/v1/leads?source=event').expect(200)).body.results;
    expect(leads.map((l) => [l.contact.firstName, l.brand])).toEqual(
      expect.arrayContaining([
        ['Ana', 'king-hydrogen'],
        ['Ben', 'airguard'],
      ])
    );
    expect((await ActivityLog.findOne({ where: { action: 'lead.imported' } })).description).toBe('imported 2 leads from a CSV file');
    // a later batch of a big file: rows numbered from the offset; repeats within the batch skipped
    const second = await marketer
      .post('/api/v1/leads/import')
      .send({
        offset: 500,
        rows: [
          { firstName: 'Cara', email: 'cara@clinic.test', organizationName: 'lopez dental' },
          { firstName: 'Cara again', email: 'CARA@clinic.test' },
        ],
      })
      .expect(200);
    expect(second.body).toEqual({ total: 2, created: 1, skipped: [{ row: 502, reason: 'Same email as row 501' }] });
    const cara = await Contact.findOne({ where: { email: 'cara@clinic.test' }, include: ['organization'] });
    expect(cara.organization.name).toBe('Lopez Dental'); // matched the existing practice, case-insensitive

    const rep = await actingAs('sales-executive');
    await rep.post('/api/v1/leads/import').send({ rows: [{ firstName: 'X', email: 'x@x.test' }] }).expect(403);
  });

  test('a website newsletter sign-up becomes a lead, unless the person already has an open lead or deal', async () => {
    const subscribe = (email) => request(app).post('/api/v1/public/newsletter/subscribe').send({ email }).expect(200);
    await subscribe('reader@clinic.test');
    const lead = await Lead.findOne({ include: ['contact'] });
    expect(lead).toMatchObject({ source: 'newsletter', status: 'new', ownerId: null, interest: 'Newsletter sign-up' });
    expect(lead.contact.firstName).toBe('reader');

    const manager = await actingAs('sales-manager');
    await createUser('sales-executive');
    await manager.post('/api/v1/deals').send({ contact: { firstName: 'Dana', email: 'dana@clinic.test' }, brand: 'airguard' }).expect(201);
    await subscribe('dana@clinic.test'); // already on an open deal
    expect(await Lead.count()).toBe(1);
  });
});
