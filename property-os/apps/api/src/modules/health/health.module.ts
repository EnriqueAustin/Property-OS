import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller';
import { RedisHealthIndicator } from './redis.health';

/**
 * Health module (audit P1). Relies on the global CacheModule for the shared
 * Redis client (REDIS_CLIENT) and TypeORM's default connection for the DB
 * ping.
 */
@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [RedisHealthIndicator],
})
export class HealthModule {}
