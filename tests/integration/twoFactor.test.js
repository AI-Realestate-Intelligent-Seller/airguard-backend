const request = require('supertest');
const { authenticator } = require('otplib');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { VerificationCode } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { actingAs, PASSWORD } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

/** a code for the next 30s step (the current one was used while confirming) */
const nextCode = (secret) => authenticator.clone({ epoch: Date.now() + 30000, window: 1 }).generate(secret);
const lastEmailCode = () =>
  outbox
    .filter((m) => m.template === 'verificationCode')
    .at(-1)
    .text.match(/\b(\d{6})\b/)[1];
const login = (email) => request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });

describe('Two-factor authentication', () => {
  test('authenticator app: setup, sign-in, wrong code, replay protection, disable', async () => {
    const me = await actingAs('analyst');
    const setup = await me.post('/api/v1/auth/2fa/totp/setup').expect(200);
    expect(setup.body.qrCode).toMatch(/^data:image\/png;base64,/);
    expect(setup.body.otpauthUrl).toContain('AirGuard%20CRM');

    await me.post('/api/v1/auth/2fa/totp/confirm').send({ code: '000000' }).expect(400);
    const enabled = await me
      .post('/api/v1/auth/2fa/totp/confirm')
      .send({ code: authenticator.generate(setup.body.secret) })
      .expect(200);
    expect(enabled.body).toMatchObject({ totpEnabled: true, emailTwoFactorEnabled: false });
    expect(enabled.body.totpSecret).toBeUndefined();
    expect((await me.get('/api/v1/auth/2fa').expect(200)).body).toEqual({ totp: true, email: false, primary: 'totp' });

    // password alone no longer signs in
    const step1 = await login(me.user.email).expect(200);
    expect(step1.body).toMatchObject({ twoFactorRequired: true, method: 'totp', methods: ['totp'] });
    expect(step1.body.tokens).toBeUndefined();

    const { challengeToken } = step1.body;
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken, method: 'totp', code: '123456' })
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken, method: 'email', code: '123456' })
      .expect(400);
    const code = nextCode(setup.body.secret);
    const done = await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken, method: 'totp', code })
      .expect(200);
    expect(done.body.tokens.access.token).toBeTruthy();
    // the same code can't be used twice
    await request(app).post('/api/v1/auth/login/verify').send({ challengeToken, method: 'totp', code }).expect(401);
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken: 'garbage', method: 'totp', code })
      .expect(401);

    await me.post('/api/v1/auth/2fa/totp/disable').send({ password: 'wrong' }).expect(400);
    await me.post('/api/v1/auth/2fa/totp/disable').send({ password: PASSWORD }).expect(200);
    expect((await login(me.user.email).expect(200)).body.tokens).toBeTruthy();
  });

  test('email codes: enable, sign-in with emailed code, attempts limit', async () => {
    const me = await actingAs('analyst');
    await me.post('/api/v1/auth/2fa/email/send-code').expect(200);
    await me.post('/api/v1/auth/2fa/email/send-code').expect(429); // resend cooldown
    await me.post('/api/v1/auth/2fa/email/confirm').send({ code: lastEmailCode() }).expect(200);

    const step1 = await login(me.user.email).expect(200);
    expect(step1.body).toMatchObject({
      twoFactorRequired: true,
      method: 'email',
      email: { sentTo: expect.stringMatching(/\*+@/) },
    });
    const code = lastEmailCode();
    // 5 wrong attempts lock that code
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/v1/auth/login/verify')
        .send({ challengeToken: step1.body.challengeToken, method: 'email', code: code === '111111' ? '222222' : '111111' })
        .expect(401);
    }
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken: step1.body.challengeToken, method: 'email', code })
      .expect(401);

    // a fresh code works (bypass the resend cooldown for the test)
    await VerificationCode.update({ createdAt: new Date(Date.now() - 60000) }, { where: {} });
    await request(app).post('/api/v1/auth/login/send-code').send({ challengeToken: step1.body.challengeToken }).expect(200);
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken: step1.body.challengeToken, method: 'email', code: lastEmailCode() })
      .expect(200);
  });

  test('both on: authenticator app first, email as fallback; admin can reset', async () => {
    const me = await actingAs('analyst');
    const setup = await me.post('/api/v1/auth/2fa/totp/setup').expect(200);
    await me
      .post('/api/v1/auth/2fa/totp/confirm')
      .send({ code: authenticator.generate(setup.body.secret) })
      .expect(200);
    await me.post('/api/v1/auth/2fa/email/send-code').expect(200);
    await me.post('/api/v1/auth/2fa/email/confirm').send({ code: lastEmailCode() }).expect(200);

    outbox.length = 0;
    const step1 = await login(me.user.email).expect(200);
    expect(step1.body).toMatchObject({ method: 'totp', methods: ['totp', 'email'] });
    expect(outbox).toHaveLength(0); // no email until they ask for it

    await request(app).post('/api/v1/auth/login/send-code').send({ challengeToken: step1.body.challengeToken }).expect(200);
    await request(app)
      .post('/api/v1/auth/login/verify')
      .send({ challengeToken: step1.body.challengeToken, method: 'email', code: lastEmailCode() })
      .expect(200);

    const admin = await actingAs('super-admin');
    const reset = await admin.post(`/api/v1/users/${me.user.id}/reset-2fa`).expect(200);
    expect(reset.body).toMatchObject({ totpEnabled: false, emailTwoFactorEnabled: false });
    expect((await login(me.user.email).expect(200)).body.tokens).toBeTruthy();
  });
});
