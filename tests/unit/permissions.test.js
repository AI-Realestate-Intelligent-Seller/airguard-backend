const { hasPermission, allPermissions, modules, isSuperRole } = require('../../src/config/permissions');

describe('permissions', () => {
  test('"*" grants everything', () => {
    expect(hasPermission(['*'], 'users:delete')).toBe(true);
  });

  test('exact permission is granted, others are not', () => {
    expect(hasPermission(['users:read'], 'users:read')).toBe(true);
    expect(hasPermission(['users:read'], 'users:update')).toBe(false);
  });

  test('"<module>:*" grants every action of that module only', () => {
    expect(hasPermission(['sales:*'], 'sales:assign')).toBe(true);
    expect(hasPermission(['sales:*'], 'products:read')).toBe(false);
  });

  test('empty / missing permissions deny', () => {
    expect(hasPermission([], 'dashboard:read')).toBe(false);
    expect(hasPermission(undefined, 'dashboard:read')).toBe(false);
  });

  test('catalogue is flattened into unique module:action keys', () => {
    const expected = modules.reduce((n, m) => n + m.actions.length, 0);
    expect(allPermissions).toHaveLength(expected);
    expect(new Set(allPermissions).size).toBe(expected);
    expect(allPermissions).toContain('inquiries:assign');
  });

  test('isSuperRole', () => {
    expect(isSuperRole({ permissions: ['*'] })).toBe(true);
    expect(isSuperRole({ permissions: ['users:*'] })).toBe(false);
    expect(isSuperRole(null)).toBe(false);
  });
});
