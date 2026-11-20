// Runs in every test worker before any module is loaded.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_SSL = 'false';
process.env.DATABASE_LOGGING = 'false';
// empty = caching off. dotenv won't overwrite an already-set key, so this beats .env
// and the suite can never reach the real Redis.
process.env.REDIS_URL = '';
process.env.JWT_SECRET = 'test-secret-that-is-definitely-longer-than-32-characters';

// storage + SMTP are required by config but not used by the test suite
Object.assign(process.env, {
  ACCESS_KEY_ID: 'test',
  SECRET_ACCESS_KEY: 'test',
  SUPABASE_STORAGE_BUCKET: 'test',
  SUPABASE_S3_ENDPOINT: 'http://localhost',
  SUPABASE_S3_REGION: 'test',
  SUPABASE_PROJECT_URL: 'http://localhost',
  // keep uploads in Postgres: the suite must not reach a real storage bucket
  STORAGE_DRIVER: 'db',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '465',
  SMTP_USER: 'test',
  SMTP_PASSWORD: 'test',
  SMTP_FROM: 'test@test.local',
});
