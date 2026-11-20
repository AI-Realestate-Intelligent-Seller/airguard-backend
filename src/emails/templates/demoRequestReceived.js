const { layout, heading, paragraph, detailsCard, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: we got your demo request (website form). */
module.exports = ({ booking }) => {
  const product = f.productLabel(booking.brand, booking.productName);
  const preferred = [booking.preferredDate, booking.preferredTime].filter(Boolean).join(' · ');
  return {
    subject: `We received your demo request (${booking.reference})`,
    html: layout({
      preheader: `Thanks for your interest in ${product}. We'll be in touch to confirm a time.`,
      body: [
        heading('Thanks — your demo request is in'),
        paragraph(`Hi ${esc(f.firstName(booking.contact))},`),
        paragraph(
          `Thank you for your interest in <strong>${esc(product)}</strong>. A member of our team will contact you shortly to confirm a time that works for you.`
        ),
        detailsCard([
          ['Reference', booking.reference],
          ['Product', product],
          ['Format', f.demoTypeLabel(booking.type)],
          ['Preferred time', preferred],
        ]),
        muted('Need to change something? Just reply to this email and quote your reference.'),
      ].join(''),
    }),
    text: `Hi ${f.firstName(booking.contact)},\n\nThanks for your interest in ${product}. We'll contact you shortly to confirm a time.\n\nReference: ${booking.reference}\n\nAirGuard Health`,
  };
};
