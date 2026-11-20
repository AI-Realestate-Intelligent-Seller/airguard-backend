const { layout, heading, paragraph, detailsCard, button, muted, esc } = require('../layout');
const f = require('../format');

/** Everyone in the meeting (customers and staff), one name per member. */
const attendees = (booking) =>
  (booking.members || [])
    .map((m) =>
      m.contact ? f.name(m.contact) : m.user ? `${f.name(m.user)} (AirGuard)` : `${m.guestName || m.guestEmail} (AirGuard)`
    )
    .filter(Boolean)
    .join('\n');

/**
 * Demo booked (or moved). Sent to every member and the host.
 * recipient: the person this copy goes to (defaults to the main customer); isStaff: AirGuard team member.
 */
module.exports = ({ booking, rescheduled = false, recipient = booking.contact, isStaff = false, isGuest = false }) => {
  const product = f.productLabel(booking.brand, booking.productName);
  const when = f.formatWhen(booking.scheduledAt);
  const isLink = /^https?:\/\//i.test(booking.location || '');
  const where =
    booking.type === 'virtual'
      ? isLink
        ? 'Video call (link below)'
        : booking.location || 'Video call — link to follow'
      : booking.location;
  return {
    subject: `${rescheduled ? 'Your demo has been rescheduled' : 'Your demo is confirmed'} — ${when}`,
    html: layout({
      preheader: `${product} demo · ${when}`,
      body: [
        heading(rescheduled ? 'Your demo has a new time' : 'Your demo is confirmed'),
        paragraph(`Hi ${esc(f.firstName(recipient))},`),
        paragraph(
          isStaff
            ? `You're on the AirGuard team for the <strong>${esc(product)}</strong> demo with ${esc(f.name(booking.contact))}${booking.contact?.organization?.name ? ` (${esc(booking.contact.organization.name)})` : ''}${rescheduled ? '. It has a new time:' : ':'}`
            : rescheduled
              ? `We've moved your <strong>${esc(product)}</strong> demo. Here are the updated details:`
              : `We're looking forward to showing you <strong>${esc(product)}</strong>. Here are the details:`
        ),
        detailsCard([
          ['When', `${when}\n${booking.durationMinutes} minutes`],
          ['Format', f.demoTypeLabel(booking.type)],
          ['Where', where],
          [isStaff ? 'Host' : 'Your host', f.name(booking.owner)],
          ['Attendees', attendees(booking)],
          ['Reference', booking.reference],
        ]),
        isLink ? button('Join the demo', booking.location) : '',
        muted(
          isGuest
            ? `You were invited by email${booking.owner ? ` by ${esc(f.name(booking.owner))}` : ''}. ${isLink ? 'Use the button above to join at the time shown.' : 'Your host will share any joining details.'}`
            : isStaff
              ? 'Open the demo in AirGuard CRM to see the customer details and notes.'
              : "Can't make it? Reply to this email and we'll find another time."
        ),
      ].join(''),
    }),
    text: `Hi ${f.firstName(recipient)},\n\nYour ${product} demo is ${rescheduled ? 'rescheduled' : 'confirmed'}.\nWhen: ${when} (${booking.durationMinutes} min)\nFormat: ${f.demoTypeLabel(booking.type)}\n${booking.location ? `Where: ${booking.location}\n` : ''}Reference: ${booking.reference}\n\nAirGuard Health`,
  };
};
