const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { ActivityLog, Token } = require('../../src/models');
const { createUser, login, actingAs, PASSWORD } = require('../fixtures/user.fixture');

setupTestDB();

describe('Auth', () => {
  test('login returns tokens, role and permissions (never the password)', async () => {
    const user = await createUser('sales-manager');
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email.toUpperCase(), password: PASSWORD })
      .expect(200);

    expect(res.body.tokens.access.token).toBeDefined();
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.user.role.slug).toBe('sales-manager');
    expect(res.body.user.permissions).toContain('sales:*');
    expect(res.body.user.lastLoginAt).toBeTruthy();
    expect(await ActivityLog.count({ where: { action: 'auth.login', actorId: user.id } })).toBe(1);
  });

  test('wrong password → 401 and a failed-login audit entry', async () => {
    const user = await createUser('analyst');
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'nope-nope1' }).expect(401);
    expect(await ActivityLog.count({ where: { action: 'auth.login_failed', entityId: user.id } })).toBe(1);
  });

  test('deactivated user cannot log in', async () => {
    const user = await createUser('analyst', { isActive: false });
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }).expect(403);
  });

  test('refresh rotates the token; the old one cannot be reused', async () => {
    const user = await createUser('analyst');
    const { tokens } = await login(user);
    const res = await request(app)
      .post('/api/v1/auth/refresh-tokens')
      .send({ refreshToken: tokens.refresh.token })
      .expect(200);
    expect(res.body.tokens.refresh.token).not.toBe(tokens.refresh.token);
    await request(app).post('/api/v1/auth/refresh-tokens').send({ refreshToken: tokens.refresh.token }).expect(401);
  });

  test('GET /auth/me requires a token', async () => {
    await request(app).get('/api/v1/auth/me').expect(401);
    const me = await actingAs('support-agent');
    const res = await me.get('/api/v1/auth/me').expect(200);
    expect(res.body.role.name).toBe('Customer Support');
  });

  test('PATCH /auth/me updates own profile and is audited', async () => {
    const me = await actingAs('analyst');
    const res = await me.patch('/api/v1/auth/me').send({ jobTitle: 'Data Lead', lastName: '' }).expect(200);
    expect(res.body.jobTitle).toBe('Data Lead');
    expect(res.body.lastName).toBeNull();
    const log = await ActivityLog.findOne({ where: { action: 'user.updated', actorId: me.user.id } });
    expect(log.metadata.changes.jobTitle).toEqual([null, 'Data Lead']);
  });

  test('change password signs out every session', async () => {
    const me = await actingAs('analyst');
    await me.post('/api/v1/auth/change-password').send({ currentPassword: 'wrong', newPassword: 'NewPass123' }).expect(400);
    await me.post('/api/v1/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'NewPass123' }).expect(204);
    expect(await Token.count({ where: { userId: me.user.id } })).toBe(0);
    await request(app).post('/api/v1/auth/login').send({ email: me.user.email, password: 'NewPass123' }).expect(200);
  });
});
