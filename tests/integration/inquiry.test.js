const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Inquiry, InquiryMessage } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const sent = (template) => outbox.filter((m) => m.template === template);
const form = (overrides = {}) =>
  request(app)
    .post('/api/v1/public/inquiries')
    .send({
      inbox: 'product',
      firstName: 'Amina',
      lastName: 'Raza',
      email: 'amina@clinic.test',
      subject: 'Price for XP units',
      message: 'How much for 4 units?',
      ...overrides,
    });

/** Put people on an inbox team (as a manager). */
const setTeam = (manager, key, users) =>
  manager
    .patch(`/api/v1/inquiries/inboxes/${key}`)
    .send({ memberIds: users.map((u) => u.id) })
    .expect(200);

describe('Inquiry inbox', () => {
  test('inboxes: seeded list with counts; public topics hide the email inbox; managers set teams', async () => {
    const manager = await actingAs('sales-manager');
    const res = await manager.get('/api/v1/inquiries/inboxes').expect(200);
    expect(res.body.inboxes.map((b) => b.key)).toEqual(['product', 'orders', 'partnerships', 'email', 'general']);
    expect(res.body.inboxes[0]).toMatchObject({
      name: 'Product & sales',
      autoAssign: true,
      members: [],
      counts: { open: 0, unassigned: 0 },
    });
    expect(res.body.inboxes.find((b) => b.key === 'email').receivesEmail).toBe(true);
    expect(res.body.inboundEmail).toMatchObject({ inbox: 'email' });

    const topics = await request(app).get('/api/v1/public/inquiries/topics').expect(200);
    expect(topics.body.map((t) => t.key)).toEqual(['product', 'orders', 'partnerships', 'general']);

    const exec = await createUser('sales-executive');
    const team = await setTeam(manager, 'product', [exec]);
    expect(team.body.members.map((m) => m.id)).toEqual([exec.id]);

    // people without inquiry access can't join; only managers can change settings
    const writer = await createUser('marketing');
    await manager
      .patch('/api/v1/inquiries/inboxes/product')
      .send({ memberIds: [writer.id] })
      .expect(400);
    const execApi = await actingAs('sales-executive');
    await execApi.patch('/api/v1/inquiries/inboxes/product').send({ autoAssign: false }).expect(403);

    // custom inbox
    const created = await manager
      .post('/api/v1/inquiries/inboxes')
      .send({ name: 'Clinic installs', icon: 'wrench', color: 'amber', isPublic: true })
      .expect(201);
    expect(created.body).toMatchObject({ key: 'clinic-installs', sortOrder: 5 });
  });

  test('website form: round-robin across the team, acknowledgement to the customer, notice to the assignee', async () => {
    const manager = await actingAs('sales-manager');
    const [a, b] = [await createUser('sales-executive'), await createUser('sales-executive')];
    await setTeam(manager, 'product', [a, b]);

    const refs = [];
    for (let i = 0; i < 3; i += 1) refs.push((await form({ subject: `Question ${i + 1}` }).expect(201)).body.reference);
    expect(refs).toEqual(['INQ-0001', 'INQ-0002', 'INQ-0003']);

    const rows = await Inquiry.findAll({ order: [['number', 'ASC']] });
    const order = [...[a.id, b.id]].sort();
    expect(rows.map((r) => r.assigneeId)).toEqual([order[0], order[1], order[0]]);
    expect(rows.every((r) => r.status === 'open' && r.channel === 'web')).toBe(true);

    expect(sent('inquiryReceived')).toHaveLength(3);
    expect(sent('inquiryReceived')[0]).toMatchObject({
      to: 'amina@clinic.test',
      subject: expect.stringContaining('INQ-0001'),
    });
    expect(sent('assignedToYou')).toHaveLength(3);
    expect(sent('assignedToYou')[0].html).toContain('assigned to you automatically');
    const note = await InquiryMessage.findOne({ where: { inquiryId: rows[0].id, authorType: 'system' } });
    expect(note.body).toMatch(/automatically \(Product & sales team rotation\)/);

    // same customer → one contact
    const detail = await manager.get(`/api/v1/inquiries/${rows[2].id}`).expect(200);
    expect(detail.body.otherInquiries).toHaveLength(2);

    // auto-assign off or no team → stays unassigned
    await manager.patch('/api/v1/inquiries/inboxes/product').send({ autoAssign: false }).expect(200);
    await form().expect(201);
    expect((await Inquiry.findOne({ where: { number: 4 } })).assigneeId).toBeNull();
    await form({ inbox: 'orders', orderNumber: 'KH-1001' }).expect(201);
    expect((await Inquiry.findOne({ where: { number: 5 } })).status).toBe('new');

    // the email inbox and unknown topics aren't open to the form; the honeypot drops bots
    await form({ inbox: 'email' }).expect(400);
    await form({ inbox: 'nope' }).expect(400);
    await form({ website: 'spam.example' }).expect(202);
    expect(await Inquiry.count()).toBe(5);
  });

  test('working an inquiry: claim, assign rules, reply by email, follow-up, move, resolve, queues and stats', async () => {
    const manager = await actingAs('sales-manager');
    const exec = await actingAs('sales-executive');
    const other = await createUser('support-agent');
    const created = await exec
      .post('/api/v1/inquiries')
      .send({
        inbox: 'product',
        contact: { firstName: 'Bilal', email: 'bilal@dental.test' },
        subject: 'Called about LT model',
        message: 'Wants a quote for 2 LT units',
        channel: 'phone',
        assigneeId: null,
      })
      .expect(201);
    const id = created.body.id;
    expect(created.body).toMatchObject({ status: 'new', assigneeId: null, channel: 'phone', inbox: { key: 'product' } });

    // executives can claim but not assign others
    await exec.patch(`/api/v1/inquiries/${id}/assignee`).send({ assigneeId: other.id }).expect(403);
    const claimed = await exec.patch(`/api/v1/inquiries/${id}/assignee`).send({ assigneeId: exec.user.id }).expect(200);
    expect(claimed.body.status).toBe('open');
    expect((await exec.get('/api/v1/inquiries?inbox=product&status=open&assigneeId=me').expect(200)).body.totalResults).toBe(
      1
    );

    // reply → emailed with a Message-ID, waiting on customer, follow-up set in the same step
    const due = new Date(Date.now() - 60000).toISOString();
    const replied = await exec
      .post(`/api/v1/inquiries/${id}/messages`)
      .send({ body: 'Quote attached: $2,400', followUpAt: due })
      .expect(201);
    expect(replied.body).toMatchObject({ status: 'pending', email: { to: 'bilal@dental.test', sent: true } });
    expect(replied.body.firstResponseAt).toBeTruthy();
    const mail = sent('inquiryReply')[0];
    expect(mail.subject).toBe('Re: [INQ-0001] Called about LT model');
    expect(mail.messageId).toMatch(/^<inq\..+@.+>$/);

    // follow-up due queue + stats
    expect((await exec.get('/api/v1/inquiries?inbox=product&followUp=due').expect(200)).body.totalResults).toBe(1);
    const stats = await exec.get('/api/v1/inquiries/stats?inbox=product').expect(200);
    expect(stats.body).toMatchObject({ open: 1, followUpDue: 1, mine: 1, unassigned: 0, byStatus: { pending: 1 } });

    // notes stay internal; move to another inbox; search by reference
    await exec.post(`/api/v1/inquiries/${id}/messages`).send({ body: 'Prefers WhatsApp', kind: 'note' }).expect(201);
    expect(sent('inquiryReply')).toHaveLength(1);
    const moved = await exec.patch(`/api/v1/inquiries/${id}`).send({ inbox: 'orders', orderNumber: 'AG-778' }).expect(200);
    expect(moved.body).toMatchObject({ inbox: { key: 'orders' }, orderNumber: 'AG-778' });
    expect(
      moved.body.messages.some(
        (m) => m.authorType === 'system' && /moved this from Product & sales to Orders & deliveries/.test(m.body)
      )
    ).toBe(true);
    expect((await exec.get('/api/v1/inquiries?search=INQ-1').expect(200)).body.results[0].id).toBe(id);

    // resolving clears the follow-up; spam is hidden unless asked for
    const resolved = await exec.patch(`/api/v1/inquiries/${id}/status`).send({ status: 'resolved' }).expect(200);
    expect(resolved.body).toMatchObject({ status: 'resolved', followUpAt: null });
    expect(resolved.body.resolvedAt).toBeTruthy();
    await exec.patch(`/api/v1/inquiries/${id}/status`).send({ status: 'spam' }).expect(200);
    expect((await exec.get('/api/v1/inquiries').expect(200)).body.totalResults).toBe(0);
    expect((await exec.get('/api/v1/inquiries?status=spam').expect(200)).body.totalResults).toBe(1);

    // managers assign anyone on inquiries; archived inboxes need their open inquiries moved first
    const second = await manager
      .post('/api/v1/inquiries')
      .send({ inbox: 'general', contact: { firstName: 'Zara' }, subject: 'Media request', message: 'Interview?' })
      .expect(201);
    await manager.patch(`/api/v1/inquiries/${second.body.id}/assignee`).send({ assigneeId: other.id }).expect(200);
    expect(sent('assignedToYou').at(-1)).toMatchObject({ to: other.email });
    await manager.patch('/api/v1/inquiries/inboxes/general').send({ isActive: false }).expect(400);

    const history = await manager.get(`/api/v1/inquiries/${id}/activity`).expect(200);
    expect(history.body.results.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'inquiry.created',
        'inquiry.assigned',
        'inquiry.replied',
        'inquiry.note_added',
        'inquiry.moved',
        'inquiry.status_changed',
      ])
    );

    const analyst = await actingAs('analyst');
    await analyst.get('/api/v1/inquiries').expect(200);
    await analyst
      .post('/api/v1/inquiries')
      .send({ inbox: 'general', contact: { firstName: 'X' }, subject: 'Nope', message: 'x' })
      .expect(403);
    await exec.delete(`/api/v1/inquiries/${id}`).expect(403);
    await manager.delete(`/api/v1/inquiries/${id}`).expect(403); // delete is ops/admin only
  });

  describe('received email (IMAP)', () => {
    const { simpleParser } = require('mailparser');
    const { normalizeParsedEmail } = require('../../src/utils/inboundEmail');
    const inquiryService = require('../../src/services/inquiry.service');
    const savedImap = { ...config.imap };
    const savedInbound = { ...config.inboundEmail };
    beforeAll(() => {
      Object.assign(config.imap, { user: 'inbox@airguard.test', password: 'pw' });
      Object.assign(config.inboundEmail, { address: 'inbox@airguard.test' });
    });
    afterAll(() => {
      Object.assign(config.imap, savedImap);
      Object.assign(config.inboundEmail, savedInbound);
    });

    /** A raw email as read from the mailbox → the same handling the IMAP check uses. */
    const receive = async ({
      from = 'Nadia Khan <Nadia@Hospital.test>',
      subject = 'Bulk order for our hospital',
      body = 'We need 12 units.\r\n\r\nOn Mon, 9 Nov 2026, someone wrote:\r\n> old stuff',
      id = 'abc-123@mail.hospital.test',
      inReplyTo,
      cc,
    } = {}) => {
      const raw = [
        `From: ${from}`,
        'To: inbox@airguard.test',
        cc && `Cc: ${cc}`,
        `Subject: ${subject}`,
        id && `Message-ID: <${id}>`,
        inReplyTo && `In-Reply-To: ${inReplyTo}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
      ]
        .filter((l) => l !== undefined && l !== null && l !== false)
        .join('\r\n');
      return inquiryService.receiveEmail(normalizeParsedEmail(await simpleParser(raw)), { actor: null });
    };

    test('creates an inquiry in the email inbox, ignores the same message twice, threads the customer reply and reopens', async () => {
      const first = await receive();
      expect(first).toMatchObject({ created: true, duplicate: false });
      const inquiry = await Inquiry.findOne({ include: ['inbox', 'contact'] });
      expect(inquiry).toMatchObject({ channel: 'email', subject: 'Bulk order for our hospital', status: 'new' });
      expect(inquiry.inbox.key).toBe('email');
      expect(inquiry.contact).toMatchObject({ firstName: 'Nadia', lastName: 'Khan', email: 'nadia@hospital.test' });
      const firstMessage = await InquiryMessage.findOne({ where: { inquiryId: inquiry.id } });
      expect(firstMessage.body).toBe('We need 12 units.'); // quoted thread stripped
      expect(sent('inquiryReceived')).toHaveLength(0); // no auto-replies to email

      expect(await receive()).toMatchObject({ duplicate: true });
      expect(await Inquiry.count()).toBe(1);

      // staff reply (Reply-To = the mailbox the CRM reads) → customer answers → threaded + reopened
      const staff = await actingAs('sales-manager');
      await staff.post(`/api/v1/inquiries/${inquiry.id}/messages`).send({ body: 'Sure, sending a quote.' }).expect(201);
      const reply = sent('inquiryReply')[0];
      expect(reply).toMatchObject({ replyTo: 'inbox@airguard.test', inReplyTo: '<abc-123@mail.hospital.test>' });
      const answered = await receive({
        from: 'nadia@hospital.test',
        subject: 'Re: [INQ-0001] Bulk order for our hospital',
        body: 'Great, thanks!\r\n> Sure, sending a quote.',
        id: 'reply-1@mail.hospital.test',
        inReplyTo: reply.messageId,
      });
      expect(answered).toMatchObject({ created: false });
      const after = await staff.get(`/api/v1/inquiries/${inquiry.id}`).expect(200);
      expect(after.body.status).toBe('open');
      expect(after.body.messages.filter((m) => m.authorType === 'customer').map((m) => m.body)).toEqual([
        'We need 12 units.',
        'Great, thanks!',
      ]);
    });

    test('replies can copy people (Cc/Bcc); their answers thread in, and received Cc lists are kept for reply-all', async () => {
      // the customer copies a colleague (and our own mailbox, which is ignored)
      await receive({ cc: 'Dr. Ali <Ali@Hospital.test>, inbox@airguard.test' });
      const inquiry = await Inquiry.findOne();
      const first = await InquiryMessage.findOne({ where: { inquiryId: inquiry.id } });
      expect(first).toMatchObject({ emailFrom: 'nadia@hospital.test', emailCc: ['ali@hospital.test'] });

      const staff = await actingAs('sales-manager');
      const res = await staff
        .post(`/api/v1/inquiries/${inquiry.id}/messages`)
        .send({
          body: 'Quote attached.',
          cc: ['ali@hospital.test', 'NADIA@hospital.test', 'finance@hospital.test'],
          bcc: ['boss@airguard.test', 'finance@hospital.test'],
        })
        .expect(201);
      // the customer is never copied; nobody is in both lists
      expect(res.body.email).toMatchObject({
        to: 'nadia@hospital.test',
        cc: ['ali@hospital.test', 'finance@hospital.test'],
        bcc: ['boss@airguard.test'],
        sent: true,
      });
      const mail = sent('inquiryReply')[0];
      expect(mail).toMatchObject({
        to: 'nadia@hospital.test',
        cc: ['ali@hospital.test', 'finance@hospital.test'],
        bcc: ['boss@airguard.test'],
      });
      const reply = res.body.messages.find((m) => m.body === 'Quote attached.');
      expect(reply).toMatchObject({
        emailCc: ['ali@hospital.test', 'finance@hospital.test'],
        emailBcc: ['boss@airguard.test'],
      });

      // the colleague answers the copy: it threads into the same inquiry, with who sent it
      const answered = await receive({
        from: 'Dr. Ali <ali@hospital.test>',
        subject: 'Re: Bulk order',
        body: 'Approved from my side.',
        id: 'ali-1@hospital.test',
        inReplyTo: mail.messageId,
      });
      expect(answered).toMatchObject({ created: false });
      const last = await InquiryMessage.findOne({
        where: { inquiryId: inquiry.id, emailMessageId: '<ali-1@hospital.test>' },
      });
      expect(last).toMatchObject({ authorType: 'customer', emailFrom: 'ali@hospital.test', body: 'Approved from my side.' });

      await staff
        .post(`/api/v1/inquiries/${inquiry.id}/messages`)
        .send({ body: 'x', cc: ['not-an-email'] })
        .expect(400);
      // notes never email anyone, so copies are ignored
      const note = await staff
        .post(`/api/v1/inquiries/${inquiry.id}/messages`)
        .send({ kind: 'note', body: 'internal', cc: ['ali@hospital.test'] })
        .expect(201);
      expect(note.body.messages.find((m) => m.body === 'internal').emailCc).toBeNull();
    });

    test('subject reference threads only for the same sender; no sender is rejected', async () => {
      await receive();
      // same sender, no thread headers, reference in the subject → same inquiry
      expect(
        await receive({
          from: 'nadia@hospital.test',
          subject: 'Re: [INQ-0001] Bulk order',
          body: 'Any update?',
          id: 'x1@h.test',
        })
      ).toMatchObject({ created: false });
      // someone else quoting the reference → a new inquiry
      const other = await receive({
        from: 'Eve <eve@else.test>',
        subject: 'Fwd: [INQ-0001] Bulk order',
        body: 'Hi',
        id: 'x2@h.test',
      });
      expect(other).toMatchObject({ created: true });
      expect(other.inquiry.reference).toBe('INQ-0002');
      await expect(
        inquiryService.receiveEmail({ fromEmail: null, subject: 'x', text: 'x', references: [] })
      ).rejects.toThrow(/no sender/);
    });
  });
});
