const app = require('./app');
const config = require('./config/config');
const logger = require('./config/logger');
const { sequelize } = require('./models');

let server;

const start = async () => {
  try {
    await sequelize.authenticate();
    logger.info('Connected to PostgreSQL');
  } catch (err) {
    logger.error(`Unable to connect to PostgreSQL: ${err.message}`);
    process.exit(1);
  }

  server = app.listen(config.port, () => {
    logger.info(`API listening on http://localhost:${config.port}/api/v1 (${config.env})`);
  });
  // IMAP_POLL_MINUTES > 0: read the mailbox on a timer (long-running servers; Vercel uses a cron instead)
  require('./services/imapInbox.service').startPolling();
  // PROPOSAL_CHECK_SECONDS > 0: send scheduled proposals on a timer (Vercel: cron → /public/proposals/send-due)
  require('./services/proposal.service').startScheduler();
};

const shutdown = async (code = 0) => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    logger.info('Server closed');
  }
  await require('./services/cache.service')
    .close()
    .catch(() => {});
  await sequelize.close().catch(() => {});
  process.exit(code);
};

/*
 * On Vercel the app runs as a serverless function: Vercel imports this file and uses the
 * exported Express app. Never listen or call process.exit() there — a crash would turn
 * every request into FUNCTION_INVOCATION_FAILED. Sequelize connects lazily per request.
 */
if (process.env.VERCEL) {
  sequelize
    .authenticate()
    .then(() => logger.info('Connected to PostgreSQL'))
    .catch((err) => logger.error(`Unable to connect to PostgreSQL: ${err.message}`));
  module.exports = app;
  return;
}

const unexpectedErrorHandler = (error) => {
  logger.error(error);
  shutdown(1);
};

process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);
process.on('SIGTERM', () => {
  logger.info('SIGTERM received');
  shutdown(0);
});
process.on('SIGINT', () => shutdown(0));

start();
