const setupTestDB = require('../setup/setupTestDB');
const { ActivityLog } = require('../../src/models');
const { actingAs, createUser, roleBySlug } = require('../fixtures/user.fixture');

setupTestDB();

describe('Roles', () => {
  test('lists the 8 built-in roles with user counts', async () => {
    const admin = await actingAs('super-admin');
    await createUser('analyst');
    const res = await admin.get('/api/v1/roles').expect(200);
    expect(res.body.map((r) => r.slug)).toEqual([
      'super-admin',
      'operations-manager',
      'sales-manager',
      'sales-executive',
      'support-agent',
      'product-manager',
      'analyst',
      'marketing',
    ]);
    expect(res.body.find((r) => r.slug === 'analyst').userCount).toBe(1);
    expect(res.body.find((r) => r.slug === 'super-admin').isLocked).toBe(true);
  });

  test('permission catalogue is exposed', async () => {
    const me = await actingAs('analyst');
    const res = await me.get('/api/v1/roles/permissions').expect(200);
    expect(res.body.modules.map((m) => m.key)).toContain('inquiries');
    expect(res.body.actionLabels.read).toBe('View');
  });

  test('create, update and delete a custom role (audited)', async () => {
    const admin = await actingAs('super-admin');
    const created = await admin
      .post('/api/v1/roles')
      .send({ name: 'Field Technician', color: 'emerald', permissions: ['dashboard:read', 'inquiries:read'] })
      .expect(201);
    expect(created.body).toMatchObject({ slug: 'field-technician', isSystem: false, userCount: 0 });

    await admin.post('/api/v1/roles').send({ name: 'field technician', permissions: [] }).expect(409);
    await admin
      .post('/api/v1/roles')
      .send({ name: 'Bad', permissions: ['users:fly'] })
      .expect(400);
    await admin
      .post('/api/v1/roles')
      .send({ name: 'Sneaky', permissions: ['*'] })
      .expect(400);

    const updated = await admin
      .patch(`/api/v1/roles/${created.body.id}`)
      .send({ permissions: ['dashboard:read', 'inquiries:update'], description: 'On-site service' })
      .expect(200);
    expect(updated.body.permissions).toEqual(['dashboard:read', 'inquiries:update']);
    const log = await ActivityLog.findOne({ where: { action: 'role.updated', entityId: created.body.id } });
    expect(log.metadata.permissions).toEqual({ added: ['inquiries:update'], removed: ['inquiries:read'] });

    await admin.delete(`/api/v1/roles/${created.body.id}`).expect(204);
  });

  test('guards: locked super admin, built-in names, roles in use', async () => {
    const admin = await actingAs('super-admin');
    const superRole = await roleBySlug('super-admin');
    const sales = await roleBySlug('sales-manager');

    await admin
      .patch(`/api/v1/roles/${superRole.id}`)
      .send({ permissions: ['dashboard:read'] })
      .expect(403);
    await admin.patch(`/api/v1/roles/${sales.id}`).send({ name: 'Renamed' }).expect(400);
    await admin.delete(`/api/v1/roles/${sales.id}`).expect(400);

    // built-in role permissions are editable (restored afterwards: roles outlive each test file)
    const original = [...sales.permissions];
    try {
      const res = await admin
        .patch(`/api/v1/roles/${sales.id}`)
        .send({ permissions: ['dashboard:read', 'sales:*'] })
        .expect(200);
      expect(res.body.permissions).toEqual(['dashboard:read', 'sales:*']);
    } finally {
      // a static update: sales.update() would see "no change" (the instance still holds the old list) and skip the save
      await sales.constructor.update({ permissions: original }, { where: { id: sales.id } });
    }

    const custom = await admin.post('/api/v1/roles').send({ name: 'Temp', permissions: [] }).expect(201);
    await createUser('analyst', { roleId: custom.body.id });
    await admin.delete(`/api/v1/roles/${custom.body.id}`).expect(409);
  });

  test('roles:manage is required to change roles', async () => {
    const ops = await actingAs('operations-manager');
    await ops.get('/api/v1/roles').expect(200);
    await ops.post('/api/v1/roles').send({ name: 'X', permissions: [] }).expect(403);
  });
});
