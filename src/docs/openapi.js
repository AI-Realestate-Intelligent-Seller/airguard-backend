const pkg = require('../../package.json');
const config = require('../config/config');
const operations = require('./operations');
const { toSchema, toParameters } = require('./joiToSchema');

const errorResponse = (description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

const toOpenApiPath = (path) => path.replace(/:(\w+)/g, '{$1}');

const buildOperation = (o) => {
  const val = o.validation || {};
  const pathParams = (o.path.match(/:(\w+)/g) || []).map((p) => p.slice(1));
  const documentedParams = toParameters(val.params, 'path');
  const parameters = [
    ...documentedParams,
    // path params without a validation entry still need to be listed
    ...pathParams
      .filter((n) => !documentedParams.some((p) => p.name === n))
      .map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
    ...toParameters(val.query, 'query'),
  ];

  const status = String(o.status || 200);
  const okContent = o.produces
    ? { [o.produces]: { schema: { type: 'string', format: o.produces.startsWith('image') ? 'binary' : undefined } } }
    : { 'application/json': { schema: { type: 'object' } } };
  const responses = {
    [status]: status === '204' ? { description: 'Done' } : { description: 'Success', content: okContent },
  };
  if (o.validation || o.upload) responses['400'] = errorResponse('Invalid input');
  if (o.auth) responses['401'] = errorResponse('Not signed in');
  if (typeof o.auth === 'string') responses['403'] = errorResponse(`Requires the \`${o.auth}\` permission`);
  if (pathParams.length) responses['404'] = errorResponse('Not found');

  const authNote =
    o.auth === false ? 'Public.' : typeof o.auth === 'string' ? `Requires permission \`${o.auth}\`.` : 'Any signed-in user.';

  return {
    tags: [o.tag],
    summary: o.summary,
    description: authNote,
    operationId: `${o.method}${o.path.replace(/[/:-](\w)/g, (_, c) => c.toUpperCase()).replace(/\W/g, '')}`,
    ...(o.auth === false ? { security: [] } : {}),
    ...(parameters.length && { parameters }),
    ...(val.body && { requestBody: { required: true, content: { 'application/json': { schema: toSchema(val.body) } } } }),
    ...(o.upload && {
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
          },
        },
      },
    }),
    responses,
  };
};

/** The OpenAPI 3.0 document for /api/v1. */
const buildSpec = () => {
  const paths = {};
  operations.forEach((o) => {
    const p = toOpenApiPath(o.path);
    paths[p] = paths[p] || {};
    paths[p][o.method] = buildOperation(o);
  });
  return {
    openapi: '3.0.3',
    info: {
      title: 'AirGuard CRM API',
      version: pkg.version,
      description:
        'REST API behind AirGuard CRM and the public website.\n\n' +
        '**Auth:** call `POST /auth/login`, copy `tokens.access.token` and press **Authorize**. ' +
        'If two-step verification is on, login returns a `challengeToken`; finish with `POST /auth/login/verify`.\n\n' +
        "Permissions are `module:action` strings granted by the user's role.",
    },
    servers: [
      { url: '/api/v1', description: 'This server' },
      ...(config.urls?.api ? [{ url: `${config.urls.api}/api/v1`, description: 'Configured public URL' }] : []),
    ],
    tags: [...new Set(operations.map((o) => o.tag))].map((name) => ({ name })),
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            code: { type: 'integer', example: 400 },
            message: { type: 'string', example: '"email" must be a valid email' },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths,
  };
};

module.exports = { buildSpec };
