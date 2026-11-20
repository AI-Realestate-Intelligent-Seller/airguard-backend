const { simpleParser } = require('mailparser');
const { normalizeParsedEmail, parseAddress, stripQuotedReply } = require('../../src/utils/inboundEmail');

describe('received email parsing', () => {
  test('addresses', () => {
    expect(parseAddress('"Jane Doe" <Jane@X.com>')).toEqual({ name: 'Jane Doe', email: 'jane@x.com' });
    expect(parseAddress('jane@x.com')).toEqual({ name: null, email: 'jane@x.com' });
  });

  test('an HTML-only email with thread headers and an auto-reply flag', async () => {
    const raw = [
      'From: Ali <Ali@Clinic.test>',
      'Subject: Hello',
      'Message-ID: <m1@clinic.test>',
      'In-Reply-To: <inq.1@airguard.test>',
      'References: <a@x> <inq.1@airguard.test>',
      'Auto-Submitted: auto-replied',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Need <b>help</b></p><br>Thanks &amp; regards',
    ].join('\r\n');
    const email = normalizeParsedEmail(await simpleParser(raw));
    expect(email).toMatchObject({
      fromEmail: 'ali@clinic.test',
      fromName: 'Ali',
      subject: 'Hello',
      messageId: '<m1@clinic.test>',
      inReplyTo: '<inq.1@airguard.test>',
      autoSubmitted: true,
    });
    expect(email.references).toEqual(['<a@x>', '<inq.1@airguard.test>']);
    expect(email.text).toMatch(/^Need help\n+Thanks & regards$/);
  });

  test('quoted replies are stripped (Gmail and Outlook styles); a fully quoted body is kept; empty subject', async () => {
    expect(stripQuotedReply('Yes please\n\nOn Tue, 10 Nov 2026 at 09:00, Team <x@y.z> wrote:\n> earlier')).toBe(
      'Yes please'
    );
    expect(stripQuotedReply('Works now\r\n\r\nFrom: AirGuard\r\nSent: Monday\r\nSubject: Re')).toBe('Works now');
    expect(stripQuotedReply('> only quoted')).toBe('> only quoted');
    expect(normalizeParsedEmail(await simpleParser('From: x@y.z\r\n\r\nhi')).subject).toBe('(no subject)');
  });
});
