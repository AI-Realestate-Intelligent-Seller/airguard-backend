const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

describe('Kohda panel', () => {
  test('token needs sign-in', async () => {
    await request(app).get('/api/kohda-panel/token').expect(401);
  });

  test('a pass from /token is accepted by /verify', async () => {
    const me = await actingAs('super-admin');
    const { body } = await me.get('/api/kohda-panel/token').expect(200);
    const res = await request(app).post('/api/kohda-panel/verify').send({ token: body.token }).expect(200);
    expect(res.body).toEqual({ sub: me.user.id, name: me.user.fullName, email: me.user.email, role: 'super admin' });
  });

  test('verify refuses a bad pass', async () => {
    await request(app).post('/api/kohda-panel/verify').send({ token: 'nope' }).expect(401);
    await request(app).post('/api/kohda-panel/verify').send({}).expect(401);
  });

  test('data refuses unsigned requests', async () => {
    const res = await request(app).post('/api/kohda-panel/data').send({ payload: '{}', signature: 'AAAA' }).expect(401);
    expect(res.body).toMatchObject({ ok: false, code: 'signature' });
  });
});
