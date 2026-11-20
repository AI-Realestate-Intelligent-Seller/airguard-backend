const setupTestDB = require('../setup/setupTestDB');
const { actingAs, createUser } = require('../fixtures/user.fixture');

setupTestDB();

describe('Meta', () => {
  test('exposes option lists for the CRM', async () => {
    const me = await actingAs('analyst');
    const res = await me.get('/api/v1/meta').expect(200);
    expect(res.body.options.brands.map((b) => b.value)).toEqual(['airguard', 'king-hydrogen', 'arcane-herb']);
    expect(res.body.options.openTicketStatuses).toEqual(['new', 'open', 'pending']);
    expect(res.body.permissions.modules.map((m) => m.key)).toEqual(
      expect.arrayContaining(['demos', 'support', 'newsletter', 'books', 'customers'])
    );
  });

  test('staff picker lists active members with the permission', async () => {
    const me = await actingAs('support-agent');
    const inactive = await createUser('support-agent', { isActive: false });
    await createUser('sales-executive');
    const res = await me.get('/api/v1/meta/staff?permission=support:read').expect(200);
    const ids = res.body.map((u) => u.id);
    expect(ids).toContain(me.user.id);
    expect(ids).not.toContain(inactive.id);
    expect(res.body.every((u) => u.role)).toBe(true);
    await me.get('/api/v1/meta/staff?permission=bogus:thing').expect(400);
  });
});
