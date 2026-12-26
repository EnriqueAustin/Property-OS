import { Global, Module } from '@nestjs/common';
import { CacheModule } from '../cache/cache.module';
import { LockService } from './lock.service';

/**
 * Provides the Redis-backed distributed LockService application-wide. Relies on
 * the shared REDIS_CLIENT exported by the (global) CacheModule.
 */
@Global()
@Module({
  imports: [CacheModule],
  providers: [LockService],
  exports: [LockService],
})
export class LocksModule {}
