/**
 * Shared DB settings. Used by:
 *  - src/models/index.js (runtime Sequelize instance)
 *  - sequelize-cli (migrations/seeders, wired through .sequelizerc)
 */
const pg = require('pg');
const config = require('./config');

const options = {
  url: config.db.url,
  dialect: 'postgres',
  // pass the driver explicitly: Sequelize loads it with a dynamic require, which
  // serverless bundlers (Vercel) can't trace → "Please install pg package manually"
  dialectModule: pg,
  logging: config.db.logging ? console.log : false, // eslint-disable-line no-console
  define: {
    underscored: true, // snake_case columns (created_at, user_id, …)
    timestamps: true,
  },
  dialectOptions: config.db.ssl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
  migrationStorageTableName: 'sequelize_migrations',
  seederStorage: 'sequelize',
  seederStorageTableName: 'sequelize_seeders',
};

// sequelize-cli picks the block matching NODE_ENV
module.exports = {
  development: options,
  test: options,
  staging: options,
  production: options,
};
