import * as Joi from 'joi';

/**
 * Boot-time environment validation (audit P1: "Validate required env vars at
 * boot"). Used by ConfigModule.forRoot({ validationSchema }). In production the
 * required secrets below must be present or the app refuses to start, so we
 * never silently ship broken email links, unsigned JWTs or an unencrypted
 * accounting token store.
 *
 * The rule of thumb: anything the app cannot function safely without in prod is
 * `.required()` when NODE_ENV=production, and `.optional()` everywhere else so
 * local dev and tests stay friction-free.
 */

const requiredInProd = (schema: Joi.Schema) =>
  Joi.when('NODE_ENV', {
    is: 'production',
    then: schema.required(),
    otherwise: schema.optional(),
  });

const flag = () => Joi.boolean().truthy('true').falsy('false', '');

/** In production, refuses short secrets and the example values from .env.example, which are public. */
const secret = () =>
  Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().min(32).pattern(/change[_-]/i, { invert: true, name: 'example value' }).required(),
    otherwise: Joi.string().empty('').optional(),
  });

const requiredWith = (key: string, value: string) =>
  Joi.string().empty('').when(key, { is: value, then: Joi.required(), otherwise: Joi.optional() });

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().default(3001),

  // --- Database (always required; dev has sensible fallbacks in data-source) ---
  DB_HOST: requiredInProd(Joi.string()),
  DB_PORT: Joi.number().default(5432),
  DB_USER: requiredInProd(Joi.string()),
  DB_PASSWORD: requiredInProd(Joi.string()),
  DB_NAME: requiredInProd(Joi.string()),
  DB_POOL_MAX: Joi.number().default(20),
  DB_MIGRATIONS_RUN: flag().default(false),
  DB_SSL: flag().default(false),
  DB_SSL_CA_FILE: Joi.string().empty('').optional(),
  // Behind a load balancer or reverse proxy: how many, or their addresses.
  TRUST_PROXY: Joi.string().empty('').optional(),

  // --- Auth secrets ---
  JWT_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  JWT_EXPIRY: Joi.string().default('15m'),

  // --- URLs (hard-coded localhost fallbacks produce broken prod links) ---
  FRONTEND_URL: requiredInProd(Joi.string().uri()),
  // PayFast sends payment confirmations here.
  API_URL: requiredInProd(Joi.string().uri()),
  APP_URL: Joi.string().uri().empty('').optional(),
  // CORS is further validated in main.ts (refuse '*' / empty in production).
  CORS_ORIGINS: requiredInProd(Joi.string()),

  // --- Encryption at rest for accounting/PII OAuth tokens ---
  ACCOUNTING_ENCRYPTION_KEY: secret(),
  GUEST_PII_ENCRYPTION_KEY: Joi.string().min(32).empty('').optional(),

  // --- Transactional email (Resend) ---
  RESEND_API_KEY: requiredInProd(Joi.string()),
  EMAIL_FROM: requiredInProd(Joi.string()),

  // --- Redis (cache, locks, queues) ---
  REDIS_HOST: requiredInProd(Joi.string()),
  REDIS_PORT: Joi.number().optional(),
  REDIS_USERNAME: Joi.string().empty('').optional(),
  REDIS_PASSWORD: Joi.string().empty('').optional(),
  REDIS_TLS: flag().default(false),

  // --- Optional integrations / observability ---
  SENTRY_DSN: Joi.string().uri().empty('').optional(),

  STORAGE_DRIVER: Joi.string().valid('local', 's3').empty('').default('local'),
  S3_BUCKET: requiredWith('STORAGE_DRIVER', 's3'),
  S3_PUBLIC_BASE_URL: requiredWith('STORAGE_DRIVER', 's3'),
  S3_REGION: Joi.string().empty('').optional(),
  S3_ACCESS_KEY_ID: Joi.string().empty('').optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().empty('').optional(),
  S3_ENDPOINT: Joi.string().uri().empty('').optional(),

  CHANNEX_API_KEY: Joi.string().empty('').optional(),
  CHANNEX_API_URL: Joi.string().uri().empty('').optional(),
})
  // Allow unknown keys (many optional integration vars not enumerated above).
  .unknown(true);
