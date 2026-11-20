const { layout, heading, paragraph, detailsCard, muted, esc } = require('../layout');
const f = require('../format');

/** Demo cancelled. Sent to every member and the host (recipient = this copy's person). */
module.exports = ({ booking, reason, recipient = booking.contact, isStaff = false, isGuest = false }) => {
  const product = f.productLabel(booking.brand, booking.productName);
  return {
    subject: `Your demo has been cancelled (${booking.reference})`,
    html: layout({
      preheader: `Your ${product} demo has been cancelled.`,
      body: [
        heading('Your demo has been cancelled'),
        paragraph(`Hi ${esc(f.firstName(recipient))},`),
        paragraph(
          `${isStaff ? `The <strong>${esc(product)}</strong> demo with ${esc(f.name(booking.contact))}` : `Your <strong>${esc(product)}</strong> demo`}${booking.scheduledAt ? ` on ${f.formatWhen(booking.scheduledAt)}` : ''} has been cancelled.`
        ),
        detailsCard([
          ['Reference', booking.reference],
          ['Reason', reason],
        ]),
        isStaff ? '' : muted("If you'd still like a demo, just reply to this email and we'll arrange a new time."),
      ].join(''),
    }),
    text: `Hi ${f.firstName(recipient)},\n\nYour ${product} demo (${booking.reference}) has been cancelled.${reason ? `\nReason: ${reason}` : ''}\n\nReply to this email to arrange a new time.\n\nAirGuard Health`,
  };
};
