/** Small HTML pages served by the API (unsubscribe flow), using the email look. */
const { layout, heading, paragraph, muted, esc, C, FONT } = require('./layout');

const page = (body) =>
  layout({ body, preheader: '' }).replace('<title>AirGuard Health</title>', '<title>Newsletter · AirGuard Health</title>');

const unsubscribeConfirm = ({ email, token }) =>
  page(
    [
      heading('Unsubscribe from the newsletter?'),
      paragraph(`<strong>${esc(email)}</strong> will stop receiving the AirGuard Health newsletter.`),
      `<form method="post" action="unsubscribe/one-click?token=${encodeURIComponent(token)}" style="margin:8px 0 24px;">
        <button type="submit" style="border:0;cursor:pointer;padding:12px 22px;border-radius:10px;background:${C.brand};font:600 14px/1 ${FONT};color:${C.white};">Unsubscribe</button>
      </form>`,
      muted('Changed your mind? Just close this page.'),
    ].join('')
  );

const unsubscribeDone = ({ email }) =>
  page(
    [
      heading("You've been unsubscribed"),
      paragraph(`<strong>${esc(email)}</strong> won't receive the newsletter any more.`),
      muted('You can sign up again on our website at any time.'),
    ].join('')
  );

const linkInvalid = () =>
  page(
    [
      heading('This link has expired'),
      paragraph('This unsubscribe link is no longer valid. If you still receive emails, reply to one and we’ll remove you.'),
    ].join('')
  );

module.exports = { unsubscribeConfirm, unsubscribeDone, linkInvalid };
