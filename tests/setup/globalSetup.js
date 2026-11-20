/**
 * Starts a throwaway PostgreSQL (embedded-postgres) for the test run and migrates it.
 * Tests NEVER touch the database in .env.
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { execSync } = require('child_process');
const EmbeddedPostgres = require('embedded-postgres').default;

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

module.exports = async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airguard-test-pg-'));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'test',
    password: 'test',
    port,
    persistent: false,
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('airguard_test');

  const url = `postgresql://test:test@localhost:${port}/airguard_test`;
  const env = { ...process.env, NODE_ENV: 'test', DATABASE_URL: url, DATABASE_SSL: 'false' };
  execSync('npx sequelize-cli db:migrate', { cwd: path.join(__dirname, '../..'), env, stdio: 'pipe' });

  // read by tests/setup/env.js inside each worker
  process.env.TEST_DATABASE_URL = url;
  globalThis.__TEST_PG__ = pg;
  globalThis.__TEST_PG_DIR__ = dataDir;
};
