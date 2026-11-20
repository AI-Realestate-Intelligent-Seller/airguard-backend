const { layout, heading, paragraph, muted, esc, C, FONT } = require('../layout');
const f = require('../format');

/** Staff: one-time code for signing in, turning on email 2FA, or resetting a forgotten password. */
const COPY = {
  login: {
    kind: 'sign-in',
    heading: 'Your sign-in code',
    intro: 'use this code to finish signing in to AirGuard CRM.',
    footer:
      "If you didn't try to sign in, someone may know your password. Change it from your profile and tell your administrator.",
  },
  enable_email: {
    kind: 'verification',
    heading: 'Confirm your email',
    intro: 'enter this code in AirGuard CRM to turn on email sign-in codes.',
    footer: "If you didn't request this, you can ignore this email.",
  },
  reset_password: {
    kind: 'password reset',
    heading: 'Reset your password',
    intro: 'enter this code in AirGuard CRM to choose a new password.',
    footer: "If you didn't ask to reset your password, you can ignore this email. Your password won't change.",
  },
};

module.exports = ({ user, code, purpose, minutes }) => {
  const copy = COPY[purpose] || COPY.enable_email;
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    subject: `${code} is your AirGuard CRM ${copy.kind} code`,
    html: layout({
      audience: 'staff',
      preheader: `Your code is ${spaced}. It expires in ${minutes} minutes.`,
      body: [
        heading(copy.heading),
        paragraph(`Hi ${esc(f.firstName(user))}, ${copy.intro}`),
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
          <tr><td style="padding:16px 28px;background:${C.soft};border:1px solid ${C.line};border-radius:12px;font:700 32px/1 'SFMono-Regular', Menlo, Consolas, monospace;letter-spacing:0.18em;color:${C.brand};">${esc(spaced)}</td></tr>
        </table>`,
        paragraph(
          `<span style="font:400 14px/1.6 ${FONT};color:${C.navySoft};">The code expires in ${minutes} minutes and can only be used once.</span>`
        ),
        muted(copy.footer),
      ].join(''),
    }),
    text: `Your AirGuard CRM ${copy.kind} code is ${code}. It expires in ${minutes} minutes.`,
  };
};
