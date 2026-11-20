const request = require('supertest');
const app = require('../../src/app');
const { Role, User } = require('../../src/models');

const PASSWORD = 'Password123';

const roleBySlug = (slug) => Role.findOne({ where: { slug } });

/** Insert a user with the given role slug; returns the model instance. */
const createUser = async (slug, overrides = {}) => {
  const role = await roleBySlug(slug);
  const n = Math.random().toString(36).slice(2, 8);
  return User.create({
    firstName: overrides.firstName || `User${n}`,
    lastName: overrides.lastName || 'Test',
    email: overrides.email || `${slug}.${n}@test.local`,
    password: PASSWORD,
    roleId: role.id,
    ...overrides,
  });
};

/** Log a user in through the API and return { user, tokens, access, agent } */
const login = async (user) => {
  const res = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
  return { ...res.body, access: res.body.tokens.access.token };
};

/** Create a user with a role and return an authorized supertest helper. */
const actingAs = async (slug, overrides) => {
  const user = await createUser(slug, overrides);
  const { access } = await login(user);
  const authed = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${access}`);
  return {
    user,
    access,
    get: (u) => authed('get', u),
    post: (u) => authed('post', u),
    patch: (u) => authed('patch', u),
    put: (u) => authed('put', u),
    delete: (u) => authed('delete', u),
  };
};

module.exports = { PASSWORD, roleBySlug, createUser, login, actingAs };
