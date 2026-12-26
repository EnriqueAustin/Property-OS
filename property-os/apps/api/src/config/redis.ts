import type { ConfigService } from '@nestjs/config';

/** One Redis connection setup for the cache, locks and queues. */
export function redisOptions(config: ConfigService) {
  const tls = String(config.get('REDIS_TLS') ?? '') === 'true';
  return {
    host: config.get<string>('REDIS_HOST', 'localhost'),
    port: Number(config.get('REDIS_PORT') ?? 16379),
    username: config.get<string>('REDIS_USERNAME') || undefined,
    password: config.get<string>('REDIS_PASSWORD') || undefined,
    ...(tls ? { tls: {} } : {}),
  };
}
