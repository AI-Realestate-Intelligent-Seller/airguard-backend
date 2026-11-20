/**
 * Permission catalogue — the single source of truth for what a role can grant.
 *
 * A permission is "<module>:<action>". A role stores a list of them; "*" means
 * everything and "<module>:*" means every action of one module.
 *
 * Adding a module: add an entry below, then guard its routes with
 * auth('<module>:read') etc. It shows up automatically in the role editor.
 */
const actionLabels = {
  read: 'View',
  create: 'Create',
  update: 'Edit',
  delete: 'Delete',
  assign: 'Assign',
  approve: 'Approve',
  manage: 'Manage',
  publish: 'Publish',
};

const modules = [
  { key: 'dashboard', label: 'Dashboard', description: 'Overview metrics and widgets', actions: ['read'] },
  {
    key: 'inquiries',
    label: 'Inquiry inbox',
    description: 'Inquiries in every inbox; Manage = inbox settings and teams',
    actions: ['read', 'create', 'update', 'delete', 'assign', 'manage'],
  },
  {
    key: 'sales',
    label: 'Sales pipeline',
    description: 'Deals and their stages. Without Assign people see only the deals assigned to them',
    actions: ['read', 'create', 'update', 'delete', 'assign'],
  },
  {
    key: 'leads',
    label: 'Leads',
    description: 'Marketing leads; Edit includes sending a qualified lead to sales',
    actions: ['read', 'create', 'update', 'delete'],
  },
  {
    key: 'orders',
    label: 'Orders & deliveries',
    description: 'Orders, their items, payments, shipments and tracking',
    actions: ['read', 'create', 'update', 'delete'],
  },
  {
    key: 'products',
    label: 'Product catalog',
    description: 'Brands, products, images and pricing; Publish = show on the website',
    actions: ['read', 'create', 'update', 'delete', 'publish'],
  },
  {
    key: 'customers',
    label: 'Customers',
    description: 'Contacts and the organizations they belong to',
    actions: ['read', 'create', 'update', 'delete'],
  },
  {
    key: 'demos',
    label: 'Demo bookings',
    description: 'Product demo requests and their schedule',
    actions: ['read', 'create', 'update', 'delete', 'assign'],
  },
  {
    key: 'support',
    label: 'Customer support',
    description: 'Support tickets and customer conversations',
    actions: ['read', 'create', 'update', 'delete', 'assign'],
  },
  {
    key: 'newsletter',
    label: 'Newsletter',
    description: 'Subscribers, sign-ups and unsubscribes',
    actions: ['read', 'create', 'update', 'delete'],
  },
  {
    key: 'articles',
    label: 'Articles',
    description: 'News, guides and blog posts on the public website',
    actions: ['read', 'create', 'update', 'delete', 'publish'],
  },
  {
    key: 'books',
    label: 'Bookstore',
    description: 'Books and their listings on the public website',
    actions: ['read', 'create', 'update', 'delete', 'publish'],
  },
  {
    key: 'users',
    label: 'Users',
    description: 'Team members and their access',
    actions: ['read', 'create', 'update', 'delete'],
  },
  { key: 'roles', label: 'Roles & permissions', description: 'Define what each role can do', actions: ['read', 'manage'] },
  { key: 'activity', label: 'Activity log', description: 'Audit trail of actions in the CRM', actions: ['read'] },
  { key: 'settings', label: 'Settings', description: 'Workspace-wide configuration', actions: ['manage'] },
];

const allPermissions = modules.flatMap((m) => m.actions.map((a) => `${m.key}:${a}`));

/** Everything a custom role may store: concrete permissions + "<module>:*" wildcards (never "*"). */
const assignablePermissions = [...allPermissions, ...modules.map((m) => `${m.key}:*`)];

/**
 * @param {string[]} granted - permissions held by a role
 * @param {string} permission - e.g. "users:update"
 */
const hasPermission = (granted = [], permission) => {
  if (granted.includes('*') || granted.includes(permission)) return true;
  const [moduleKey] = permission.split(':');
  return granted.includes(`${moduleKey}:*`);
};

const isSuperRole = (role) => !!role && Array.isArray(role.permissions) && role.permissions.includes('*');

module.exports = {
  actionLabels,
  modules,
  allPermissions,
  assignablePermissions,
  hasPermission,
  isSuperRole,
};
