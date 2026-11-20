const request = require('supertest');
const app = require('../../src/app');
const v1 = require('../../src/routes/v1');
const operations = require('../../src/docs/operations');

describe('API docs (Swagger)', () => {
  test('every route is documented (and nothing documented is missing)', () => {
    const routes = [];
    v1.defaultRoutes
      .filter(({ path }) => path !== '/docs')
      .forEach(({ path, route }) => {
        route.stack
          .filter((layer) => layer.route)
          .forEach((layer) =>
            Object.keys(layer.route.methods).forEach((m) =>
              routes.push(`${m} ${path}${layer.route.path === '/' ? '' : layer.route.path}`)
            )
          );
      });
    const documented = operations.map((o) => `${o.method} ${o.path}`);
    expect(routes.filter((r) => !documented.includes(r))).toEqual([]);
    expect(documented.filter((d) => !routes.includes(d))).toEqual([]);
  });

  test('serves the OpenAPI spec and the Swagger UI page', async () => {
    const spec = await request(app).get('/api/v1/docs/openapi.json').expect(200);
    expect(spec.body.openapi).toBe('3.0.3');
    const login = spec.body.paths['/auth/login'].post;
    expect(login.security).toEqual([]);
    expect(login.requestBody.content['application/json'].schema.required).toEqual(['email', 'password']);
    const ticket = spec.body.paths['/support/tickets/{ticketId}/status'].patch;
    expect(ticket.parameters[0]).toMatchObject({ name: 'ticketId', in: 'path', required: true });
    expect(ticket.requestBody.content['application/json'].schema.properties.status.enum).toContain('resolved');
    expect(ticket.responses['403'].description).toContain('support:update');

    const page = await request(app).get('/api/v1/docs').expect(200);
    expect(page.headers['content-type']).toMatch(/html/);
    expect(page.text).toContain("url: '/api/v1/docs/openapi.json'");
  });
});
