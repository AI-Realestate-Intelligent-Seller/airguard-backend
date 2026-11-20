const setupTestDB = require('../setup/setupTestDB');
const { MediaFile } = require('../../src/models');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);

describe('Profile picture', () => {
  test('upload, shown on users everywhere, replace deletes the old image, remove', async () => {
    const me = await actingAs('super-admin');
    const up = await me.put('/api/v1/auth/me/avatar').attach('file', PNG, 'me.png').expect(200);
    expect(up.body.avatarUrl).toMatch(/^\/api\/v1\/media\//);
    expect(up.body.permissions).toEqual(['*']);
    const firstId = up.body.avatarId;

    // visible in listings, details, staff pickers and activity actors
    const list = await me.get('/api/v1/users').expect(200);
    expect(list.body.results.find((u) => u.id === me.user.id).avatarUrl).toBe(up.body.avatarUrl);
    expect((await me.get(`/api/v1/users/${me.user.id}`).expect(200)).body.avatarUrl).toBe(up.body.avatarUrl);
    const staff = await me.get('/api/v1/meta/staff').expect(200);
    expect(staff.body.find((u) => u.id === me.user.id).avatarUrl).toBe(up.body.avatarUrl);
    const activity = await me.get('/api/v1/activity').expect(200);
    expect(activity.body.results[0].actor.avatarUrl).toBe(up.body.avatarUrl);

    const replaced = await me.put('/api/v1/auth/me/avatar').attach('file', PNG, 'me2.png').expect(200);
    expect(replaced.body.avatarId).not.toBe(firstId);
    expect(await MediaFile.findByPk(firstId)).toBeNull();

    const removed = await me.delete('/api/v1/auth/me/avatar').expect(200);
    expect(removed.body.avatarUrl).toBeNull();
    expect(await MediaFile.count()).toBe(0);

    await me.put('/api/v1/auth/me/avatar').attach('file', Buffer.from('nope'), 'x.png').expect(400);
  });
});
