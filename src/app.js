const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const { status: httpStatus } = require('http-status');
const config = require('./config/config');
const morgan = require('./config/morgan');
const routes = require('./routes/v1');
const kohdaPanelRoute = require('./routes/kohdaPanel.route');
const { errorConverter, errorHandler } = require('./middlewares/error');
const ApiError = require('./utils/ApiError');
const requestScope = require('./utils/requestScope');

const app = express();

// request scope first, so anything logged during the request (cache hits/misses) can name its route
app.use(requestScope.middleware);

if (config.env !== 'test') {
  app.use(morgan.successHandler);
  app.use(morgan.errorHandler);
}

// behind a proxy/load balancer (correct client IP for rate limiting)
app.set('trust proxy', 1);

// security headers (the Kohda chat panel loads its script and frame from kohda-agent.onrender.com)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", 'https://kohda-agent.onrender.com'],
        frameSrc: ["'self'", 'https://kohda-agent.onrender.com'],
      },
    },
  })
);

// CORS — allowed origins come from CORS_ORIGINS
app.use(
  cors({
    origin: config.cors.origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);

// body parsing
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// gzip
// streamed responses (live notifications) must go out as written, not buffered for compression
app.use(
  compression({
    filter: (req, res) => !String(res.getHeader('Content-Type') || '').includes('text/event-stream') && compression.filter(req, res),
  })
);

// v1 api routes
app.use('/api/v1', routes);

// Kohda chat panel: token for signed-in staff, token check and data access for Kohda's server
app.use('/api/kohda-panel', kohdaPanelRoute);

// bare domain: say what this is instead of a 404
app.get('/', (req, res) => {
  res.send({ name: 'AirGuard CRM API', version: 'v1', health: '/api/v1/health' });
});

// 404 for unknown routes
app.use((req, res, next) => {
  next(new ApiError(httpStatus.NOT_FOUND, 'Not found'));
});

// convert error to ApiError, if needed, then respond
app.use(errorConverter);
app.use(errorHandler);

module.exports = app;
