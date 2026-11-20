const fs = require('fs');

module.exports = async () => {
  if (globalThis.__TEST_PG__) await globalThis.__TEST_PG__.stop();
  if (globalThis.__TEST_PG_DIR__) fs.rmSync(globalThis.__TEST_PG_DIR__, { recursive: true, force: true });
};
