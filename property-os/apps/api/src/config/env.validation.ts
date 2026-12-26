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
  // synchronize must never be on in prod; migrations are the source of truth.
  DB_SYNCHRONIZE: Joi.boolean().truthy('true').falsy('false').default(false),
  DB_MIGRATIONS_RUN: Joi.boolean().truthy('true').falsy('false').default(false),

  // --- Auth secrets ---
  JWT_SECRET: requiredInProd(Joi.string().min(16)),
  JWT_REFRESH_SECRET: requiredInProd(Joi.string().min(16)),
  JWT_EXPIRY: Joi.string().default('15m'),

  // --- URLs (hard-coded localhost fallbacks produce broken prod links) ---
  FRONTEND_URL: requiredInProd(Joi.string().uri()),
  API_URL: Joi.string().uri().optional(),
  APP_URL: Joi.string().uri().optional(),
  // CORS is further validated in main.ts (refuse '*' / empty in production).
  CORS_ORIGINS: requiredInProd(Joi.string()),

  // --- Encryption at rest for accounting/PII OAuth tokens ---
  ACCOUNTING_ENCRYPTION_KEY: requiredInProd(Joi.string().min(32)),
  GUEST_PII_ENCRYPTION_KEY: Joi.string().min(32).optional(),

  // --- Transactional email (Resend) ---
  RESEND_API_KEY: requiredInProd(Joi.string()),
  EMAIL_FROM: requiredInProd(Joi.string()),

  // --- Redis (cache, locks, queues). The cache client and BullMQ connect via
  // host/port only (B27: REDIS_URL was accepted but never read, so removed). ---
  REDIS_HOST: requiredInProd(Joi.string()),
  REDIS_PORT: Joi.number().optional(),

  // --- Optional integrations / observability ---
  SENTRY_DSN: Joi.string().uri().optional(),

  S3_BUCKET: Joi.string().optional(),
  S3_REGION: Joi.string().optional(),
  S3_ACCESS_KEY_ID: Joi.string().optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().optional(),
  S3_ENDPOINT: Joi.string().uri().optional(),

  PAYFAST_MERCHANT_ID: Joi.string().optional(),
  PAYFAST_MERCHANT_KEY: Joi.string().optional(),
  PAYFAST_PASSPHRASE: Joi.string().optional().allow(''),
  PAYFAST_SANDBOX: Joi.boolean().truthy('true').falsy('false').optional(),

  CHANNEX_API_KEY: Joi.string().optional(),
  CHANNEX_API_URL: Joi.string().uri().optional(),
})
  // Allow unknown keys (many optional integration vars not enumerated above).
  .unknown(true);
