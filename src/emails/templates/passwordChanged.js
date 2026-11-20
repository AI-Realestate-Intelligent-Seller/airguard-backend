const config = require('../../config/config');
const { layout, heading, paragraph, button, detailsCard, muted, esc } = require('../layout');
const f = require('../format');

/** Staff: you reset your own password with "Forgot password" (security notice). */
module.exports = ({ user, ip, at = new Date() }) => ({
  subject: 'Your AirGuard CRM password was changed',
  html: layout({
    audience: 'staff',
    preheader: 'Your password was changed and every session was signed out.',
    body: [
      heading('Your password was changed'),
      paragraph(
        `Hi ${esc(f.firstName(user))}, the password for your AirGuard CRM account was just reset using a code sent to this email address. You've been signed out on every device.`
      ),
      detailsCard([
        ['Account', user.email],
        ['When', f.formatWhen(at)],
        ['IP address', ip],
      ]),
      button('Sign in', `${config.urls.crm}/login`),
      muted(
        "If you didn't do this, someone may have access to your email. Reset your password again and tell your administrator right away."
      ),
    ].join(''),
  }),
  text: `Hi ${f.firstName(user)},\n\nYour AirGuard CRM password was reset using a code sent to ${user.email}, and all sessions were signed out.\nIf this wasn't you, tell your administrator right away.\nSign in: ${config.urls.crm}/login`,
});
