const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { ActivityLog, Token, User } = require('../../src/models');
const { actingAs, createUser, login, roleBySlug, PASSWORD } = require('../fixtures/user.fixture');

setupTestDB();

const newUser = async (overrides = {}) => ({
  firstName: 'Sara',
  lastName: 'Khan',
  email: `sara.${Date.now()}@airguard.local`,
  phone: '+92 300 1234567',
  jobTitle: 'Account Executive',
  department: 'Sales',
  roleId: (await roleBySlug('sales-executive')).id,
  password: 'Welcome123',
  ...overrides,
});

describe('Users — create', () => {
  test('admin creates a user with role, createdBy and an audit entry', async () => {
    const admin = await actingAs('super-admin');
    const body = await newUser();
    const res = await admin.post('/api/v1/users').send(body).expect(201);

    expect(res.body).toMatchObject({ firstName: 'Sara', email: body.email, jobTitle: 'Account Executive', isActive: true });
    expect(res.body.role.slug).toBe('sales-executive');
    expect(res.body.createdBy.id).toBe(admin.user.id);
    expect(res.body.password).toBeUndefined();

    const log = await ActivityLog.findOne({ where: { action: 'user.created', entityId: res.body.id } });
    expect(log.actorId).toBe(admin.user.id);
    expect(log.description).toMatch(/created user Sara Khan as Sales Executive/);

    // the new user can sign in with the given password
    await request(app).post('/api/v1/auth/login').send({ email: body.email, password: 'Welcome123' }).expect(200);
  });

  test('duplicate email → 409, invalid body → 400 with every message', async () => {
    const admin = await actingAs('super-admin');
    const body = await newUser();
    await admin.post('/api/v1/users').send(body).expect(201);
    await admin
      .post('/api/v1/users')
      .send({ ...body, email: body.email.toUpperCase() })
      .expect(409);

    const res = await admin.post('/api/v1/users').send({ email: 'bad', password: 'short' }).expect(400);
    expect(res.body.message).toMatch(/firstName/);
    expect(res.body.message).toMatch(/email/);
    expect(res.body.message).toMatch(/roleId/);
  });

  test('unknown role → 400', async () => {
    const admin = await actingAs('super-admin');
    await admin
      .post('/api/v1/users')
      .send(await newUser({ roleId: '6a1f7c1e-3b1d-4c55-8f0e-6d8a1c2b9e10' }))
      .expect(400);
  });

  test('only a Super Admin can create a Super Admin', async () => {
    const ops = await actingAs('operations-manager');
    const superRole = await roleBySlug('super-admin');
    await ops
      .post('/api/v1/users')
      .send(await newUser({ roleId: superRole.id }))
      .expect(403);
    await ops
      .post('/api/v1/users')
      .send(await newUser())
      .expect(201);
  });

  test('roles without users:create are forbidden', async () => {
    const sales = await actingAs('sales-executive');
    await sales
      .post('/api/v1/users')
      .send(await newUser())
      .expect(403);
  });
});

describe('Users — list, stats, details', () => {
  test('search, role and status filters, sorting and pagination', async () => {
    const admin = await actingAs('super-admin', { firstName: 'Zed' });
    const support = await roleBySlug('support-agent');
    await createUser('support-agent', { firstName: 'Alice', jobTitle: 'Support Lead' });
    await createUser('support-agent', { firstName: 'Bob', isActive: false });
    await createUser('analyst', { firstName: 'Carol' });

    let res = await admin.get(`/api/v1/users?roleId=${support.id}&sortBy=firstName:asc`).expect(200);
    expect(res.body.results.map((u) => u.firstName)).toEqual(['Alice', 'Bob']);
    expect(res.body.results[0].role.name).toBe('Customer Support');

    res = await admin.get('/api/v1/users?status=inactive').expect(200);
    expect(res.body.results.map((u) => u.firstName)).toEqual(['Bob']);

    res = await admin.get('/api/v1/users?search=support lead').expect(200);
    expect(res.body.totalResults).toBe(1);

    res = await admin.get('/api/v1/users?limit=2&page=2&sortBy=firstName:asc').expect(200);
    expect(res.body).toMatchObject({ page: 2, limit: 2, totalResults: 4, totalPages: 2 });
    expect(res.body.results.map((u) => u.firstName)).toEqual(['Carol', 'Zed']);

    await admin.get('/api/v1/users?status=maybe').expect(400);
  });

  test('stats', async () => {
    const admin = await actingAs('super-admin');
    await createUser('analyst', { isActive: false });
    const res = await admin.get('/api/v1/users/stats').expect(200);
    expect(res.body).toMatchObject({ total: 2, active: 1, inactive: 1, newThisMonth: 2 });
    expect(res.body.byRole.reduce((n, r) => n + r.count, 0)).toBe(2);
  });

  test('details include role, creator and active sessions; 404 for unknown', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst', { createdById: admin.user.id });
    await login(target);
    await login(target);
    const res = await admin.get(`/api/v1/users/${target.id}`).expect(200);
    expect(res.body.activeSessions).toBe(2);
    expect(res.body.createdBy.id).toBe(admin.user.id);
    await admin.get('/api/v1/users/6a1f7c1e-3b1d-4c55-8f0e-6d8a1c2b9e10').expect(404);
    await admin.get('/api/v1/users/not-a-uuid').expect(400);
  });

  test('sales executive cannot list users', async () => {
    const sales = await actingAs('sales-executive');
    await sales.get('/api/v1/users').expect(403);
  });
});

describe('Users — update, role, status, password, sessions, delete', () => {
  test('profile update records only real changes; PATCH leaves omitted fields alone', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst', { phone: '123', jobTitle: 'Analyst' });
    const res = await admin
      .patch(`/api/v1/users/${target.id}`)
      .send({ jobTitle: 'Senior Analyst', phone: '123' })
      .expect(200);
    expect(res.body.jobTitle).toBe('Senior Analyst');
    expect(res.body.phone).toBe('123');
    const log = await ActivityLog.findOne({ where: { action: 'user.updated', entityId: target.id } });
    expect(log.metadata.changes).toEqual({ jobTitle: ['Analyst', 'Senior Analyst'] });
  });

  test('role, status and own-account guards', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst');
    const manager = await roleBySlug('sales-manager');

    const res = await admin.patch(`/api/v1/users/${target.id}/role`).send({ roleId: manager.id }).expect(200);
    expect(res.body.role.slug).toBe('sales-manager');
    const log = await ActivityLog.findOne({ where: { action: 'user.role_changed', entityId: target.id } });
    expect(log.metadata).toMatchObject({ from: { name: 'Analyst' }, to: { name: 'Sales Manager' } });

    await admin.patch(`/api/v1/users/${admin.user.id}/role`).send({ roleId: manager.id }).expect(400);
    await admin.patch(`/api/v1/users/${admin.user.id}/status`).send({ isActive: false }).expect(400);
    await admin.delete(`/api/v1/users/${admin.user.id}`).expect(400);
  });

  test('deactivating signs the user out everywhere and blocks their token', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst');
    const session = await login(target);

    await admin.patch(`/api/v1/users/${target.id}/status`).send({ isActive: false }).expect(200);
    expect(await Token.count({ where: { userId: target.id } })).toBe(0);
    await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${session.access}`).expect(401);

    const res = await admin.patch(`/api/v1/users/${target.id}/status`).send({ isActive: true }).expect(200);
    expect(res.body.isActive).toBe(true);
    expect(await ActivityLog.count({ where: { entityId: target.id, action: ['user.deactivated', 'user.activated'] } })).toBe(
      2
    );
  });

  test('a non-super admin cannot touch a Super Admin', async () => {
    const ops = await actingAs('operations-manager');
    const boss = await createUser('super-admin');
    const analyst = await roleBySlug('analyst');
    await ops.patch(`/api/v1/users/${boss.id}`).send({ jobTitle: 'x' }).expect(403);
    await ops.patch(`/api/v1/users/${boss.id}/role`).send({ roleId: analyst.id }).expect(403);
    await ops.patch(`/api/v1/users/${boss.id}/status`).send({ isActive: false }).expect(403);
    await ops.post(`/api/v1/users/${boss.id}/reset-password`).send({ password: 'Hacked1234' }).expect(403);
    await ops.delete(`/api/v1/users/${boss.id}`).expect(403); // ops also lacks users:delete
  });

  test('reset password + revoke sessions', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst');
    await login(target);
    await admin.post(`/api/v1/users/${target.id}/reset-password`).send({ password: 'short' }).expect(400);
    await admin.post(`/api/v1/users/${target.id}/reset-password`).send({ password: 'BrandNew123' }).expect(204);
    await request(app).post('/api/v1/auth/login').send({ email: target.email, password: PASSWORD }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: target.email, password: 'BrandNew123' }).expect(200);

    const res = await admin.post(`/api/v1/users/${target.id}/revoke-sessions`).expect(200);
    expect(res.body.revoked).toBe(1);
  });

  test('delete removes the user but keeps their audit trail', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst');
    await login(target); // creates an auth.login entry by the target
    await admin.delete(`/api/v1/users/${target.id}`).expect(204);
    expect(await User.findByPk(target.id)).toBeNull();
    const own = await ActivityLog.findOne({ where: { action: 'auth.login', entityId: target.id } });
    expect(own.actorId).toBeNull(); // FK set null
    expect(own.actorName).toBe(target.fullName); // name snapshot kept
    await admin.delete(`/api/v1/users/${target.id}`).expect(404);
  });
});

describe('Users — activity', () => {
  test('scope=performed / received / all', async () => {
    const admin = await actingAs('super-admin');
    const target = await createUser('analyst');
    const t = await login(target); // performed by target
    await admin.patch(`/api/v1/users/${target.id}`).send({ jobTitle: 'Lead' }).expect(200); // received
    await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${t.access}`)
      .send({ jobTitle: 'Lead 2' })
      .expect(200); // both

    const performed = await admin.get(`/api/v1/users/${target.id}/activity?scope=performed`).expect(200);
    expect(performed.body.results.map((a) => a.action)).toEqual(['user.updated', 'auth.login']);

    const received = await admin.get(`/api/v1/users/${target.id}/activity?scope=received`).expect(200);
    expect(received.body.totalResults).toBe(3);

    const all = await admin.get(`/api/v1/users/${target.id}/activity?limit=2`).expect(200);
    expect(all.body).toMatchObject({ totalResults: 3, totalPages: 2 });
    expect(all.body.results[0].actor).toBeDefined();
  });
});
