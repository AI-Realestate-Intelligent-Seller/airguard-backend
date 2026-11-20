const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { Token, VerificationCode, ActivityLog } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { createUser, actingAs, PASSWORD } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const api = (path) => request(app).post(`/api/v1/auth${path}`);
const codeEmails = () => outbox.filter((m) => m.template === 'verificationCode');
const lastCode = () =>
  codeEmails()
    .at(-1)
    .text.match(/\b(\d{6})\b/)[1];

describe('Forgot password', () => {
  test('email code → reset token → new password; signs out everywhere and sends a notice', async () => {
    const me = await actingAs('analyst'); // has a live refresh token
    const sent = await api('/forgot-password').send({ email: me.user.email }).expect(200);
    expect(sent.body).toEqual({ expiresInMinutes: 10, resendAfterSeconds: 30 });
    expect(codeEmails()).toHaveLength(1);
    expect(codeEmails()[0].subject).toMatch(/password reset code/);

    await api('/forgot-password/verify')
      .send({ email: me.user.email, code: lastCode() === '000000' ? '111111' : '000000' })
      .expect(400);
    const verified = await api('/forgot-password/verify').send({ email: me.user.email, code: lastCode() }).expect(200);
    const { resetToken } = verified.body;
    expect(resetToken).toBeTruthy();
    // the code is single-use
    await api('/forgot-password/verify').send({ email: me.user.email, code: lastCode() }).expect(400);

    // can't reuse the current password
    const same = await api('/reset-password').send({ resetToken, password: PASSWORD }).expect(400);
    expect(same.body.message).toMatch(/different from your current password/);
    // password rules still apply
    await api('/reset-password').send({ resetToken, password: 'short' }).expect(400);

    await api('/reset-password').send({ resetToken, password: 'BrandNew123' }).expect(204);
    expect(await Token.count({ where: { userId: me.user.id } })).toBe(0); // sessions + reset token gone
    expect(outbox.filter((m) => m.template === 'passwordChanged')).toEqual([expect.objectContaining({ to: me.user.email })]);
    expect(await ActivityLog.count({ where: { action: 'auth.password_reset' } })).toBe(1);

    // token is single-use, old password is dead, new one works
    await api('/reset-password').send({ resetToken, password: 'Another123' }).expect(401);
    await api('/login').send({ email: me.user.email, password: PASSWORD }).expect(401);
    await api('/login').send({ email: me.user.email, password: 'BrandNew123' }).expect(200);
  });

  test('same answer for unknown and deactivated accounts, and nothing is sent', async () => {
    const inactive = await createUser('analyst', { isActive: false });
    const unknown = await api('/forgot-password').send({ email: 'nobody@airguard.test' }).expect(200);
    const blocked = await api('/forgot-password').send({ email: inactive.email }).expect(200);
    expect(blocked.body).toEqual(unknown.body);
    expect(codeEmails()).toHaveLength(0);
    await api('/forgot-password/verify').send({ email: 'nobody@airguard.test', code: '123456' }).expect(400);
  });

  test('resend inside the cooldown is silent; wrong codes lock after 5 attempts; garbage token rejected', async () => {
    const user = await createUser('analyst');
    await api('/forgot-password').send({ email: user.email }).expect(200);
    await api('/forgot-password').send({ email: user.email }).expect(200); // cooldown: same answer, no second email
    expect(codeEmails()).toHaveLength(1);

    const code = lastCode();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i += 1) await api('/forgot-password/verify').send({ email: user.email, code: wrong }).expect(400);
    await api('/forgot-password/verify').send({ email: user.email, code }).expect(400);

    // a fresh code after the cooldown works
    await VerificationCode.update({ createdAt: new Date(Date.now() - 60000) }, { where: {} });
    await api('/forgot-password').send({ email: user.email }).expect(200);
    await api('/forgot-password/verify').send({ email: user.email, code: lastCode() }).expect(200);

    await api('/reset-password').send({ resetToken: 'garbage', password: 'BrandNew123' }).expect(401);
  });

  test('a sign-in code cannot be used to reset the password', async () => {
    const me = await actingAs('analyst');
    await me.post('/api/v1/auth/2fa/email/send-code').expect(200);
    await api('/forgot-password/verify').send({ email: me.user.email, code: lastCode() }).expect(400);
  });

  test('change password also rejects the current password', async () => {
    const me = await actingAs('analyst');
    const res = await me
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: PASSWORD, newPassword: PASSWORD })
      .expect(400);
    expect(res.body.message).toMatch(/different from your current password/);
  });
});
