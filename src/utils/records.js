/** Small helpers shared by the record services (bookings, tickets, books, …). */

/** '' → null for optional text fields. */
const normalize = (body = {}) =>
  Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' && v.trim() === '' ? null : v]));

const same = (a, b) => {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  return String(a) === String(b);
};

/**
 * Apply `body` to a model instance and return { field: [before, after] } for what really changed.
 * (Sequelize's changed() flags DATEONLY/DECIMAL values even when equal, so compare ourselves.)
 */
const applyChanges = (instance, body, fields) => {
  const changes = {};
  fields.forEach((field) => {
    if (body[field] === undefined) return;
    const before = instance.get(field);
    if (!same(before, body[field])) {
      changes[field] = [before ?? null, body[field] ?? null];
      instance.set(field, body[field]);
    }
  });
  return changes;
};

/** "DEM-0042" / "dem42" / "42" → 42 (for searching by reference). */
const parseReference = (search, prefix) => {
  const m = String(search || '')
    .trim()
    .match(new RegExp(`^(?:${prefix}-?)?0*(\\d{1,9})$`, 'i'));
  return m ? Number(m[1]) : null;
};

const slugify = (text) =>
  String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 150);

const personName = (p) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email : null);

module.exports = { normalize, applyChanges, parseReference, slugify, personName };
