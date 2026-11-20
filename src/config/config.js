const path = require('path');
const dotenv = require('dotenv');
const Joi = require('joi');

dotenv.config({ path: path.join(__dirname, '../../.env'), quiet: true });

const envVarsSchema = Joi.object()
  .keys({
    NODE_ENV: Joi.string().valid('production', 'staging', 'development', 'test').default('development'),
    PORT: Joi.number().default(4000),

    DATABASE_URL: Joi.string()
      .uri({ scheme: ['postgres', 'postgresql'] })
      .required()
      .description('Postgres connection URL'),
    DATABASE_SSL: Joi.boolean().default(false),
    DATABASE_LOGGING: Joi.boolean().default(false),

    JWT_SECRET: Joi.string().min(32).required().description('JWT secret key'),
    JWT_ACCESS_EXPIRATION_MINUTES: Joi.number().default(30),
    JWT_REFRESH_EXPIRATION_DAYS: Joi.number().default(30),
    JWT_RESET_PASSWORD_EXPIRATION_MINUTES: Joi.number().default(10),

    CORS_ORIGINS: Joi.string().default('http://localhost:5173').description('Comma-separated list of allowed origins'),

    SEED_ADMIN_EMAIL: Joi.string()
      .email({ tlds: { allow: false } })
      .default('admin@airguard.local'),
    SEED_ADMIN_PASSWORD: Joi.string().min(8).default('Admin@12345'),

    ACCESS_KEY_ID: Joi.string().required(),
    SECRET_ACCESS_KEY: Joi.string().required(),
    SUPABASE_S3_REGION: Joi.string().required(),
    SUPABASE_STORAGE_BUCKET: Joi.string().required(),
    SUPABASE_S3_ENDPOINT: Joi.string().required(),
    SUPABASE_PROJECT_URL: Joi.string().required(),
    // where uploaded images live: 's3' = the Supabase Storage bucket, 'db' = media_files.data (legacy / tests)
    STORAGE_DRIVER: Joi.string().valid('s3', 'db').default('s3'),

    // Redis cache. Empty = caching off (tests, and any clone without a Redis).
    // Upstash is TLS-only, so its URL must be rediss://, not redis://.
    REDIS_URL: Joi.string()
      .uri({ scheme: ['redis', 'rediss'] })
      .allow('')
      .default(''),
    CACHE_TTL_SECONDS: Joi.number().min(1).default(60),
    CACHE_PREFIX: Joi.string().default('airguard').description('Key prefix, so one Redis can serve several environments'),

    SMTP_HOST: Joi.string().required(),
    SMTP_PORT: Joi.number().required(),
    SMTP_USER: Joi.string().required(),
    SMTP_PASSWORD: Joi.string().required(),
    SMTP_FROM: Joi.string().required(),
    SMTP_SSL: Joi.boolean().default(false),

    // links inside emails
    CRM_URL: Joi.string().uri().default('http://localhost:5173').description('Where staff sign in'),
    WEBSITE_URL: Joi.string().uri().default('http://localhost:3000').description('Public marketing site'),
    EMAIL_TIMEZONE: Joi.string().default('Asia/Karachi').description('Timezone used for dates in emails'),
    INBOUND_EMAIL_SECRET: Joi.string()
      .min(16)
      .allow('')
      .default('')
      .description('Token for the IMAP check address /public/inbound-email/poll?token='),
    INBOUND_EMAIL_ADDRESS: Joi.string()
      .email()
      .allow('')
      .default('')
      .description('Reply-To on inquiry replies (defaults to IMAP_USER)'),
    ORDERS_WEBHOOK_SECRET: Joi.string()
      .min(16)
      .allow('')
      .default('')
      .description('Shared secret for POST /public/orders?token= (website purchases; empty = off)'),
    ORDER_CURRENCY: Joi.string()
      .uppercase()
      .valid('USD', 'EUR', 'GBP', 'CAD', 'AUD')
      .default('USD')
      .description('Default currency for new orders'),
    INBOUND_EMAIL_INBOX: Joi.string().default('email').description('Inbox key that new inbound emails land in'),
    // IMAP: the CRM reads a mailbox itself (e.g. Hostinger) instead of / as well as the webhook
    IMAP_HOST: Joi.string().default('imap.hostinger.com'),
    IMAP_PORT: Joi.number().default(993),
    IMAP_SECURE: Joi.boolean().default(true),
    IMAP_USER: Joi.string()
      .allow('')
      .default('')
      .description('Mailbox address, e.g. inquiries@yourdomain.com (empty = IMAP off)'),
    IMAP_PASSWORD: Joi.string().allow('').default(''),
    IMAP_MAILBOX: Joi.string().default('INBOX').description('Folder to read'),
    IMAP_ATTACHMENT_MAX_MB: Joi.number()
      .min(0.1)
      .max(50)
      .default(4)
      .description(
        'Largest email attachment imported (Vercel responses are capped at ~4.5 MB); bigger files are listed but not stored'
      ),
    IMAP_BATCH: Joi.number().integer().min(1).max(200).default(25).description('Most emails imported per check'),
    IMAP_POLL_MINUTES: Joi.number()
      .min(0)
      .default(0)
      .description(
        'Check every N minutes from a long-running server (0 = only when the poll endpoint is called, e.g. by a cron)'
      ),
    NOTIFICATION_STREAM: Joi.string()
      .valid('on', 'off')
      .default('on')
      .description('Live notifications over a streaming connection; off = the CRM checks every 30 s instead'),
    NOTIFICATION_STREAM_SECONDS: Joi.number()
      .integer()
      .min(10)
      .max(3600)
      .default(55)
      .description('How long one live connection stays open before the CRM reconnects (keep under the host limit: Vercel 60 s / 300 s)'),
    PROPOSAL_CHECK_SECONDS: Joi.number()
      .integer()
      .min(0)
      .default(60)
      .description(
        'Send scheduled proposals on a timer every N seconds from a long-running server (0 = only when /public/proposals/send-due is called, e.g. by a cron)'
      ),
    CRON_SECRET: Joi.string()
      .allow('')
      .default('')
      .description('Vercel Cron sends it as "Authorization: Bearer …"; accepted by the poll endpoint'),
    PUBLIC_API_URL: Joi.string()
      .uri()
      .default('http://localhost:4000')
      .description('Public base URL of this API (unsubscribe links)'),
  })
  .unknown();

const { value: envVars, error } = envVarsSchema.prefs({ errors: { label: 'key' } }).validate(process.env);

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

module.exports = {
  env: envVars.NODE_ENV,
  isProduction: envVars.NODE_ENV === 'production',
  port: envVars.PORT,
  db: {
    url: envVars.DATABASE_URL,
    ssl: envVars.DATABASE_SSL,
    logging: envVars.DATABASE_LOGGING,
  },
  jwt: {
    secret: envVars.JWT_SECRET,
    accessExpirationMinutes: envVars.JWT_ACCESS_EXPIRATION_MINUTES,
    refreshExpirationDays: envVars.JWT_REFRESH_EXPIRATION_DAYS,
    resetPasswordExpirationMinutes: envVars.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
  },
  cors: {
    origins: envVars.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  },
  seed: {
    adminEmail: envVars.SEED_ADMIN_EMAIL,
    adminPassword: envVars.SEED_ADMIN_PASSWORD,
  },
  aws: {
    accessKeyId: envVars.ACCESS_KEY_ID,
    secretAccessKey: envVars.SECRET_ACCESS_KEY,
    storageBucketName: envVars.SUPABASE_STORAGE_BUCKET,
    endpoint: envVars.SUPABASE_S3_ENDPOINT,
    region: envVars.SUPABASE_S3_REGION,
    projectUrl: envVars.SUPABASE_PROJECT_URL,
    driver: envVars.STORAGE_DRIVER,
  },
  cache: {
    url: envVars.REDIS_URL,
    ttl: envVars.CACHE_TTL_SECONDS,
    prefix: envVars.CACHE_PREFIX,
  },
  smtp: {
    host: envVars.SMTP_HOST,
    port: envVars.SMTP_PORT,
    user: envVars.SMTP_USER,
    pass: envVars.SMTP_PASSWORD,
    from: envVars.SMTP_FROM,
    ssl: envVars.SMTP_SSL,
  },
  urls: {
    crm: envVars.CRM_URL.replace(/\/$/, ''),
    website: envVars.WEBSITE_URL.replace(/\/$/, ''),
    api: envVars.PUBLIC_API_URL.replace(/\/$/, ''),
  },
  emailTimezone: envVars.EMAIL_TIMEZONE,
  orders: {
    webhookSecret: envVars.ORDERS_WEBHOOK_SECRET,
    currency: envVars.ORDER_CURRENCY,
  },
  inboundEmail: {
    secret: envVars.INBOUND_EMAIL_SECRET,
    // where customer replies go: the mailbox the CRM reads, unless set otherwise
    address: envVars.INBOUND_EMAIL_ADDRESS || envVars.IMAP_USER,
    inbox: envVars.INBOUND_EMAIL_INBOX,
  },
  imap: {
    host: envVars.IMAP_HOST,
    port: envVars.IMAP_PORT,
    secure: envVars.IMAP_SECURE,
    user: envVars.IMAP_USER,
    password: envVars.IMAP_PASSWORD,
    mailbox: envVars.IMAP_MAILBOX,
    batch: envVars.IMAP_BATCH,
    attachmentMaxBytes: Math.round(envVars.IMAP_ATTACHMENT_MAX_MB * 1024 * 1024),
    pollMinutes: envVars.IMAP_POLL_MINUTES,
  },
  cronSecret: envVars.CRON_SECRET,
  proposals: { checkSeconds: envVars.PROPOSAL_CHECK_SECONDS },
  notifications: { stream: envVars.NOTIFICATION_STREAM === 'on', streamSeconds: envVars.NOTIFICATION_STREAM_SECONDS },
};
