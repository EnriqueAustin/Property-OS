import { config } from 'dotenv';

const DB_NAME_PATTERN = /_(e2e|test)$/;

// The suite writes freely, so a DB_NAME from .env (the developer's own data)
// is never used: only an exported name that is clearly a test database.
const requested = process.env.DB_NAME;
process.env.DB_NAME =
  requested && DB_NAME_PATTERN.test(requested) ? requested : 'property_os_e2e';
config({ quiet: true });

// Migrations are applied once by global-setup.
process.env.DB_SYNCHRONIZE = 'false';
process.env.DB_MIGRATIONS_RUN = 'false';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ??= 'e2e-secret-at-least-16-chars';
process.env.LOG_LEVEL ??= 'silent';

// Nothing in this suite may reach a real provider, or the Redis (cache and cron
// locks) of an API that happens to be running on the same machine.
process.env.REDIS_HOST = '127.0.0.1';
process.env.REDIS_PORT = '6399';
process.env.QUEUE_DISABLED = 'true';
for (const key of Object.keys(process.env)) {
  if (
    /^(RESEND|S3|SENTRY|CHANNEX|WHATSAPP|GOOGLE|PAYFAST|BILLING|XERO|SAGE|QBO|ZOHO|FRESHBOOKS)_/.test(
      key,
    )
  ) {
    delete process.env[key];
  }
}
