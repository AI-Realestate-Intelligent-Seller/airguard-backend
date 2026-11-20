const config = require('../../config/config');
const { layout, heading, paragraph, button, esc } = require('../layout');

/** Subscriber: welcome + one-click unsubscribe link (required in every newsletter email). */
module.exports = ({ subscription }) => {
  const base = `${config.urls.api}/api/v1/public/newsletter/unsubscribe`;
  const unsubscribeUrl = `${base}?token=${subscription.unsubscribeToken}`; // page with a confirm button
  const oneClickUrl = `${base}/one-click?token=${subscription.unsubscribeToken}`; // RFC 8058 (Gmail/Apple "Unsubscribe")
  return {
    subject: 'Welcome to the AirGuard Health newsletter',
    oneClickUrl,
    html: layout({
      preheader: "You're subscribed. Product news, health tips and new releases — a few times a month.",
      footerNote: `You're receiving this because ${esc(subscription.email)} signed up. <a href="${esc(unsubscribeUrl)}" style="color:#55678a;">Unsubscribe</a>`,
      body: [
        heading("You're subscribed"),
        paragraph(`Hi ${esc(subscription.firstName || 'there')},`),
        paragraph(
          'Thanks for joining the AirGuard Health newsletter. You’ll hear from us a few times a month with product news from <strong>AirGuard</strong>, <strong>King Hydrogen</strong> and <strong>Arcane Herb</strong>, new books from Orrington Publishing, and practical health tips.'
        ),
        button('Visit our website', config.urls.website),
      ].join(''),
    }),
    text: `Thanks for subscribing to the AirGuard Health newsletter.\n\nUnsubscribe any time: ${unsubscribeUrl}`,
  };
};
