import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { RedisHealthIndicator } from './redis.health';

/**
 * Health probes (audit P1). Public (no auth) and excluded from throttling so
 * orchestrators / load balancers / uptime monitors can poll freely:
 *   - GET /health       full readiness (DB + Redis)
 *   - GET /health/live  liveness: process is up (no external deps)
 *   - GET /health/ready readiness: DB + Redis reachable
 *
 * These routes are mounted at the root (excluded from the global `api` prefix
 * in main.ts) so infra can hit conventional /health paths.
 */
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.db.pingCheck('database', { timeout: 3000 }),
      () => this.redis.isHealthy('redis'),
    ]);
  }

  @Get('live')
  @HealthCheck()
  liveness() {
    // Liveness must not depend on external services: if the event loop can
    // answer, the process is alive and should not be restarted.
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  readiness() {
    return this.health.check([
      () => this.db.pingCheck('database', { timeout: 3000 }),
      () => this.redis.isHealthy('redis'),
    ]);
  }
}
