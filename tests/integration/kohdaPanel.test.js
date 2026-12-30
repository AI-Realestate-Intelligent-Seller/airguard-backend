const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

const PANEL = 'pnl_EQh_kEtC8Uf9TukM';

describe('Kohda panel', () => {
  test('token needs a signed-in user', async () => {
    await request(app).get('/api/kohda-panel/token').expect(401);
  });

  test('token carries the user and passes verify', async () => {
    const me = await actingAs('super-admin');
    const res = await me.get('/api/kohda-panel/token').expect(200);
    const claims = jwt.decode(res.body.token, { complete: true });
    expect(claims.header.alg).toBe('HS256');
    expect(claims.payload).toMatchObject({ sub: me.user.id, email: me.user.email, role: 'super admin', aud: PANEL });
    expect(claims.payload.exp - claims.payload.iat).toBe(600);

    const ok = await request(app).post('/api/kohda-panel/verify').send({ token: res.body.token }).expect(200);
    expect(ok.body).toEqual({ sub: me.user.id, name: me.user.fullName, email: me.user.email, role: 'super admin' });
  });

  test('verify refuses a wrong key, audience or expired token', async () => {
    const key = crypto.createHash('sha256').update(`kohda-panel:${process.env.JWT_SECRET}`).digest();
    const bad = [
      jwt.sign({ sub: '1' }, 'another-key', { audience: PANEL, expiresIn: 600 }),
      jwt.sign({ sub: '1' }, key, { audience: 'other', expiresIn: 600 }),
      jwt.sign({ sub: '1', exp: Math.floor(Date.now() / 1000) - 10 }, key, { audience: PANEL }),
    ];
    for (const token of bad) await request(app).post('/api/kohda-panel/verify').send({ token }).expect(401);
    await request(app).post('/api/kohda-panel/verify').send({}).expect(401);
  });

  test('data refuses unsigned requests', async () => {
    const res = await request(app).post('/api/kohda-panel/data').send({ payload: '{}', signature: 'AAAA' }).expect(401);
    expect(res.body).toMatchObject({ ok: false, code: 'signature' });
  });
});
