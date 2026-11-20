const config = require('../../config/config');
const { layout, heading, paragraph, detailsCard, button, muted, esc } = require('../layout');
const f = require('../format');

/** Staff: your CRM account was created. The password is never emailed — the admin shares it. */
module.exports = ({ user, roleName, createdBy }) => ({
  subject: 'Your AirGuard CRM account is ready',
  html: layout({
    audience: 'staff',
    preheader: `${f.name(createdBy) || 'An administrator'} created your AirGuard CRM account.`,
    body: [
      heading('Welcome to AirGuard CRM'),
      paragraph(
        `Hi ${esc(f.firstName(user))}, ${esc(f.name(createdBy) || 'an administrator')} has created an account for you.`
      ),
      detailsCard([
        ['Sign-in email', user.email],
        ['Role', roleName],
      ]),
      button('Sign in to AirGuard CRM', `${config.urls.crm}/login`),
      muted(
        'Your administrator will share your password separately. Please change it after your first sign-in (Profile → Security).'
      ),
    ].join(''),
  }),
  text: `Hi ${f.firstName(user)},\n\nYour AirGuard CRM account is ready.\nSign in: ${config.urls.crm}/login\nEmail: ${user.email}\nRole: ${roleName}\n\nYour administrator will share your password separately.`,
});
