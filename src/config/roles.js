/**
 * Built-in (system) roles. They are created by migration 20261111000001 and can't be
 * deleted; their permissions can be tuned from the CRM (except Super Admin, which is locked).
 * Admins can add any number of custom roles on top of these.
 */
const SUPER_ADMIN = 'super-admin';

/** Display order of the built-in roles (they were inserted together, so created_at can't order them). */
const SYSTEM_ROLE_ORDER = [
  'super-admin',
  'operations-manager',
  'sales-manager',
  'sales-executive',
  'support-agent',
  'product-manager',
  'analyst',
  'marketing',
];

const roleColors = ['coral', 'navy', 'emerald', 'sky', 'violet', 'amber', 'rose', 'slate'];

module.exports = {
  SUPER_ADMIN,
  SYSTEM_ROLE_ORDER,
  roleColors,
};
