import { databaseSsl } from './database';
import { envValidationSchema } from './env.validation';
import { redisOptions } from './redis';
import { trustProxySetting } from './trust-proxy';

const key = (c: string) => c.repeat(40);
const production = {
  NODE_ENV: 'production',
  DB_HOST: 'db', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'n',
  JWT_SECRET: key('a'), JWT_REFRESH_SECRET: key('b'), ACCOUNTING_ENCRYPTION_KEY: key('c'),
  FRONTEND_URL: 'https://app.example.com', API_URL: 'https://api.example.com',
  CORS_ORIGINS: 'https://app.example.com',
  RESEND_API_KEY: 'k', EMAIL_FROM: 'a@example.com', REDIS_HOST: 'redis',
};
const problem = (extra: Record<string, unknown>) =>
  envValidationSchema.validate({ ...production, ...extra }).error?.message;

describe('production settings', () => {
  it('starts with a full configuration and blank optional values', () => {
    expect(problem({ SENTRY_DSN: '', S3_ENDPOINT: '', GUEST_PII_ENCRYPTION_KEY: '', REDIS_PASSWORD: '' })).toBeUndefined();
  });

  it.each([
    ['API_URL', undefined],
    ['JWT_SECRET', 'change_me_in_production_change_me_in_production'],
    ['ACCOUNTING_ENCRYPTION_KEY', 'change-this-in-production-use-random-32-chars'],
    ['JWT_REFRESH_SECRET', 'short'],
  ])('refuses to start with a bad %s', (name, value) => {
    expect(problem({ [name]: value })).toContain(name);
  });

  it('accepts the example values outside production', () => {
    const dev = { NODE_ENV: 'development', JWT_SECRET: 'change_me_in_production', JWT_REFRESH_SECRET: '' };
    expect(problem(dev)).toBeUndefined();
  });

  it('needs a bucket and public address for S3 storage', () => {
    expect(problem({ STORAGE_DRIVER: 's3' })).toContain('S3_BUCKET');
  });

  it('reads Redis password and TLS', () => {
    const env: Record<string, unknown> = { REDIS_HOST: 'r', REDIS_PORT: '6380', REDIS_PASSWORD: 'pw', REDIS_TLS: true };
    const config = { get: (k: string, d?: unknown) => env[k] ?? d } as any;
    expect(redisOptions(config)).toEqual({ host: 'r', port: 6380, username: undefined, password: 'pw', tls: {} });
  });

  it('only turns database TLS on when asked, and then checks the certificate', () => {
    expect(databaseSsl({})).toBe(false);
    expect(databaseSsl({ DB_SSL: 'true' })).toBe(true);
  });

  it('trusts no proxy unless told how many there are', () => {
    expect(trustProxySetting('')).toBe(false);
    expect(trustProxySetting('1')).toBe(1);
    expect(trustProxySetting('10.0.0.0/8')).toBe('10.0.0.0/8');
  });
});
