const express = require('express');
const { buildSpec } = require('../../docs/openapi');

const router = express.Router();
const SWAGGER_UI = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';

let spec;
router.get('/openapi.json', (req, res) => {
  spec = spec || buildSpec();
  res.send(spec);
});

/** Swagger UI (assets from a CDN, so nothing needs bundling on serverless hosts). */
router.get('/', (req, res) => {
  res.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; connect-src 'self'; font-src 'self' data: https:"
  );
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AirGuard CRM API · Docs</title>
  <link rel="stylesheet" href="${SWAGGER_UI}/swagger-ui.css">
  <style>
    body { margin: 0; background: #faf6ef; }
    .topbar { display: none; }
    .ag-header { background: #172236; color: #fff; padding: 16px 32px; font: 600 15px/1 Inter, system-ui, sans-serif; letter-spacing: .06em; border-bottom: 4px solid #ff6b5b; }
    .ag-header span { color: #ff6b5b; }
    .swagger-ui .info .title { color: #172236; }
    .swagger-ui .btn.authorize { color: #172236; border-color: #ff6b5b; }
    .swagger-ui .btn.authorize svg { fill: #ff6b5b; }
  </style>
</head>
<body>
  <div class="ag-header">AIRGUARD <span>CRM</span> · API</div>
  <div id="swagger"></div>
  <script src="${SWAGGER_UI}/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: '${req.baseUrl}/openapi.json',
      dom_id: '#swagger',
      deepLinking: true,
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'none',
      filter: true,
      tryItOutEnabled: true,
    });
  </script>
</body>
</html>`);
});

module.exports = router;
