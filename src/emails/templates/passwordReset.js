const config = require('../../config/config');
const { layout, heading, paragraph, button, muted, esc } = require('../layout');
const f = require('../format');

/** Staff: an admin reset your password (security notice — no password in the email). */
module.exports = ({ user, resetBy }) => ({
  subject: 'Your AirGuard CRM password was reset',
  html: layout({
    audience: 'staff',
    preheader: 'Your password was reset and all your sessions were signed out.',
    body: [
      heading('Your password was reset'),
      paragraph(
        `Hi ${esc(f.firstName(user))}, ${esc(f.name(resetBy) || 'an administrator')} reset your AirGuard CRM password. You've been signed out on every device.`
      ),
      button('Sign in', `${config.urls.crm}/login`),
      muted("Your administrator will give you the new password. If you didn't expect this, contact them right away."),
    ].join(''),
  }),
  text: `Hi ${f.firstName(user)},\n\nYour AirGuard CRM password was reset by ${f.name(resetBy) || 'an administrator'} and all sessions were signed out.\nSign in: ${config.urls.crm}/login`,
});
