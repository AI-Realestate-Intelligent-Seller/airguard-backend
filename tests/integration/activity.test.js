const setupTestDB = require('../setup/setupTestDB');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

describe('Activity log', () => {
  test('filters by action prefix, actor and search; newest first', async () => {
    const admin = await actingAs('super-admin', { firstName: 'Root' });
    const target = await createUser('analyst', { firstName: 'Tina' });
    await admin.patch(`/api/v1/users/${target.id}`).send({ jobTitle: 'Lead' }).expect(200);

    let res = await admin.get('/api/v1/activity').expect(200);
    expect(res.body.results[0].action).toBe('user.updated');

    res = await admin.get('/api/v1/activity?action=auth.').expect(200);
    expect(res.body.results.every((a) => a.action.startsWith('auth.'))).toBe(true);

    res = await admin.get(`/api/v1/activity?actorId=${admin.user.id}&search=tina`).expect(200);
    expect(res.body.totalResults).toBe(1);
    expect(res.body.results[0].actor.firstName).toBe('Root');
  });

  test('requires activity:read', async () => {
    const support = await actingAs('support-agent');
    await support.get('/api/v1/activity').expect(403);
    const analyst = await actingAs('analyst');
    await analyst.get('/api/v1/activity').expect(200);
  });
});
