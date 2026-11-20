const request = require('supertest');

/** A fake mailbox: messages = [{ uid, source, seen }] */
const mailbox = { messages: [], loginError: null, fetchError: null };
jest.mock('imapflow', () => ({
  ImapFlow: jest.fn().mockImplementation(() => ({
    connect: async () => {
      if (mailbox.loginError) throw Object.assign(new Error('auth failed'), { responseText: mailbox.loginError });
    },
    getMailboxLock: async () => ({ release: () => {} }),
    search: async (query) => mailbox.messages.filter((m) => (query.seen === false ? !m.seen : true)).map((m) => m.uid),
    fetchOne: async (uid) => {
      if (mailbox.fetchError && mailbox.fetchError === uid) throw new Error('connection reset');
      return { source: Buffer.from(mailbox.messages.find((m) => String(m.uid) === uid).source) };
    },
    messageFlagsAdd: async (uid) => {
      mailbox.messages.find((m) => String(m.uid) === uid).seen = true;
    },
    messageFlagsRemove: async (uid) => {
      mailbox.messages.find((m) => String(m.uid) === uid).seen = false;
    },
    logout: async () => {},
  })),
}));

const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Inquiry, InquiryMessage } = require('../../src/models');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

const SECRET = 'inbound-secret-for-tests-123';
const mail = ({ from, subject, body, id, inReplyTo, extra = '' }) =>
  [
    `From: ${from}`,
    'To: inquiries@airguard.test',
    `Subject: ${subject}`,
    `Message-ID: <${id}>`,
    inReplyTo ? `In-Reply-To: <${inReplyTo}>` : null,
    'Date: Wed, 11 Nov 2026 10:00:00 +0000',
    'Content-Type: text/plain; charset=utf-8',
    extra || null,
    '',
    body,
  ]
    .filter((l) => l !== null)
    .join('\r\n');

beforeEach(() => {
  Object.assign(config.imap, { user: 'inquiries@airguard.test', password: 'pw' });
  config.inboundEmail.secret = SECRET;
  config.cronSecret = '';
  mailbox.messages = [];
  mailbox.loginError = null;
  mailbox.fetchError = null;
});
afterAll(() => {
  Object.assign(config.imap, { user: '', password: '' });
  config.inboundEmail.secret = '';
});

const poll = (token = SECRET) => request(app).get(`/api/v1/public/inbound-email/poll${token ? `?token=${token}` : ''}`);

describe('IMAP mailbox import', () => {
  test('unread mail becomes inquiries, replies thread, own/robot mail is skipped, everything is marked read', async () => {
    mailbox.messages = [
      {
        uid: 1,
        seen: false,
        source: mail({
          from: 'Amina Raza <Amina@Clinic.test>',
          subject: 'Price for XP',
          body: 'How much for 4 units?',
          id: 'a1@clinic.test',
        }),
      },
      { uid: 2, seen: true, source: mail({ from: 'old@x.test', subject: 'Already read', body: 'old', id: 'old@x.test' }) },
      {
        uid: 3,
        seen: false,
        source: mail({ from: 'inquiries@airguard.test', subject: 'Our own copy', body: 'x', id: 'own@airguard.test' }),
      },
      {
        uid: 4,
        seen: false,
        source: mail({ from: 'MAILER-DAEMON@mx.test', subject: 'Undelivered', body: 'bounce', id: 'b@mx.test' }),
      },
    ];
    const first = await poll().expect(200);
    expect(first.body).toMatchObject({ checked: 3, created: 1, replies: 0, skipped: 2, failed: 0, remaining: 0 });
    expect(mailbox.messages.every((m) => m.seen)).toBe(true);
    const inquiry = await Inquiry.findOne({ include: ['contact', 'inbox'] });
    expect(inquiry).toMatchObject({ subject: 'Price for XP', channel: 'email' });
    expect(inquiry.contact).toMatchObject({ firstName: 'Amina', lastName: 'Raza', email: 'amina@clinic.test' });
    expect(inquiry.inbox.key).toBe('email');

    // a reply (quoted thread stripped) lands on the same inquiry; the same message twice is a duplicate
    mailbox.messages.push({
      uid: 5,
      seen: false,
      source: mail({
        from: 'amina@clinic.test',
        subject: 'Re: Price for XP',
        body: 'Thanks!\r\n\r\nOn Tue, Nov 10, 2026 at 9:00 AM AirGuard wrote:\r\n> earlier',
        id: 'a2@clinic.test',
        inReplyTo: 'a1@clinic.test',
      }),
    });
    mailbox.messages.push({
      uid: 6,
      seen: false,
      source: mail({
        from: 'amina@clinic.test',
        subject: 'Price for XP',
        body: 'How much for 4 units?',
        id: 'a1@clinic.test',
      }),
    });
    const second = await poll().expect(200);
    expect(second.body).toMatchObject({ checked: 2, created: 0, replies: 1, duplicates: 1 });
    const messages = await InquiryMessage.findAll({
      where: { inquiryId: inquiry.id, authorType: 'customer' },
      order: [['createdAt', 'ASC']],
    });
    expect(messages.map((m) => m.body)).toEqual(['How much for 4 units?', 'Thanks!']);
  });

  test('attachments: real files are stored (not inline logos), big ones listed only, downloads are staff-only and never rendered; old imports get their files back', async () => {
    const pdf = Buffer.from('%PDF-1.4 quote for 3 units');
    const b64 = (buf) => buf.toString('base64');
    const multipart = (id) =>
      [
        'From: Amina Raza <amina@clinic.test>',
        'Subject: Quote request with files',
        `Message-ID: <${id}>`,
        'Content-Type: multipart/mixed; boundary="MIX"',
        '',
        '--MIX',
        'Content-Type: multipart/related; boundary="REL"',
        '',
        '--REL',
        'Content-Type: text/html; charset=utf-8',
        '',
        '<p>Please see the attached floor plan.</p><img src="cid:logo@clinic">',
        '--REL',
        'Content-Type: image/png',
        'Content-ID: <logo@clinic>',
        'Content-Disposition: inline; filename="logo.png"',
        'Content-Transfer-Encoding: base64',
        '',
        b64(Buffer.from('fake-png-logo')),
        '--REL--',
        '--MIX',
        'Content-Type: application/pdf; name="floor-plan.pdf"',
        'Content-Disposition: attachment; filename="floor-plan.pdf"',
        'Content-Transfer-Encoding: base64',
        '',
        b64(pdf),
        '--MIX',
        'Content-Type: text/html; name="page.html"',
        'Content-Disposition: attachment; filename="page.html"',
        'Content-Transfer-Encoding: base64',
        '',
        b64(Buffer.from('<script>alert(1)</script>')),
        '--MIX',
        'Content-Type: application/zip; name="photos.zip"',
        'Content-Disposition: attachment; filename="photos.zip"',
        'Content-Transfer-Encoding: base64',
        '',
        b64(Buffer.alloc(2048, 1)),
        '--MIX',
        "Content-Type: application/pdf; name*=UTF-8''r%C3%A9sum%C3%A9.pdf",
        "Content-Disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf",
        'Content-Transfer-Encoding: base64',
        '',
        b64(pdf),
        '--MIX--',
      ].join('\r\n');

    config.imap.attachmentMaxBytes = 1024; // the 2 KB zip is "too large"
    try {
      mailbox.messages = [{ uid: 20, seen: false, source: multipart('files-1@clinic.test') }];
      expect((await poll().expect(200)).body).toMatchObject({ created: 1 });
    } finally {
      config.imap.attachmentMaxBytes = 4 * 1024 * 1024;
    }

    const manager = await actingAs('sales-manager');
    const inquiry = await Inquiry.findOne({ where: { subject: 'Quote request with files' } });
    const detail = await manager.get(`/api/v1/inquiries/${inquiry.id}`).expect(200);
    const files = detail.body.messages[0].attachments;
    expect(files.map((f) => [f.filename, f.mimeType, f.available])).toEqual([
      ['floor-plan.pdf', 'application/pdf', true],
      ['page.html', 'text/html', true],
      ['photos.zip', 'application/zip', false],
      ['résumé.pdf', 'application/pdf', true],
    ]); // the inline logo is not an attachment
    expect(files[2].skippedReason).toMatch(/Larger than/);
    expect(files[0]).not.toHaveProperty('data');

    const pdfRes = await manager.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[0].id}`).buffer(true).expect(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.headers['content-disposition']).toMatch(/^attachment; filename="floor-plan.pdf"/);
    expect(Buffer.from(pdfRes.body).equals(pdf)).toBe(true);
    const htmlRes = await manager.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[1].id}`).expect(200);
    expect(htmlRes.headers['content-type']).toBe('application/octet-stream'); // never rendered
    expect(htmlRes.headers['x-content-type-options']).toBe('nosniff');
    const accented = await manager.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[3].id}`).expect(200);
    expect(accented.headers['content-disposition']).toContain("filename*=UTF-8''r%C3%A9sum%C3%A9.pdf");
    await manager.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[2].id}`).expect(410); // too large, not stored
    await request(app).get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[0].id}`).expect(401);
    const marketing = await actingAs('marketing');
    await marketing.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[0].id}`).expect(200); // marketing can read inquiries
    const exec = await actingAs('product-manager');
    await exec.get(`/api/v1/inquiries/${inquiry.id}/attachments/${files[0].id}`).expect(200);

    // an email imported before attachments existed: marking it unread again brings its files in
    const { InquiryAttachment } = require('../../src/models');
    await InquiryAttachment.destroy({ where: { inquiryId: inquiry.id } });
    mailbox.messages = [{ uid: 21, seen: false, source: multipart('files-1@clinic.test') }];
    expect((await poll().expect(200)).body).toMatchObject({ duplicates: 1 });
    expect(await InquiryAttachment.count({ where: { inquiryId: inquiry.id } })).toBe(4);
  });

  test('a temporary failure leaves the message unread for the next check; batches report what is left', async () => {
    config.imap.batch = 1;
    try {
      mailbox.messages = [
        { uid: 7, seen: false, source: mail({ from: 'a@x.test', subject: 'One', body: '1', id: 'one@x.test' }) },
        { uid: 8, seen: false, source: mail({ from: 'b@x.test', subject: 'Two', body: '2', id: 'two@x.test' }) },
      ];
      mailbox.fetchError = '7';
      const res = await poll().expect(200);
      expect(res.body).toMatchObject({ checked: 1, failed: 1, remaining: 1 });
      expect(mailbox.messages[0].seen).toBe(false);
    } finally {
      config.imap.batch = 25;
    }
    mailbox.fetchError = null;
    const again = await poll().expect(200);
    expect(again.body).toMatchObject({ checked: 2, created: 2, failed: 0 });
  });

  test('auth: token or Bearer (incl. CRON_SECRET); off when IMAP is not configured; staff can check now', async () => {
    await poll(null).expect(401);
    await poll('wrong-wrong-wrong-wrong').expect(401);
    config.cronSecret = 'cron-secret-from-vercel-123';
    await request(app)
      .get('/api/v1/public/inbound-email/poll')
      .set('Authorization', 'Bearer cron-secret-from-vercel-123')
      .expect(200);
    await request(app).post('/api/v1/public/inbound-email/poll').set('Authorization', `Bearer ${SECRET}`).expect(200);

    mailbox.loginError = 'Invalid credentials';
    const failed = await poll().expect(502);
    expect(failed.body.message).toMatch(/Could not sign in to .*Invalid credentials/);
    mailbox.loginError = null;

    const manager = await actingAs('sales-manager');
    mailbox.messages = [
      { uid: 9, seen: false, source: mail({ from: 'c@x.test', subject: 'Hi', body: 'hello', id: 'c@x.test' }) },
    ];
    expect((await manager.post('/api/v1/inquiries/inboxes/check-email').expect(200)).body.created).toBe(1);
    const inboxes = await manager.get('/api/v1/inquiries/inboxes').expect(200);
    expect(inboxes.body.inboundEmail.imap).toMatchObject({
      configured: true,
      user: 'inquiries@airguard.test',
      host: 'imap.hostinger.com',
      mailbox: 'INBOX',
    });
    const exec = await actingAs('sales-executive');
    await exec.post('/api/v1/inquiries/inboxes/check-email').expect(403);

    config.imap.password = '';
    await poll().expect(404);
  });
});
