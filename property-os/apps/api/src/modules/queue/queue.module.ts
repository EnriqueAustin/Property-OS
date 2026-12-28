import { DynamicModule, Global, Module, Provider } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { EMAIL_QUEUE, DEFAULT_JOB_OPTIONS, isQueueDisabled } from './queue.constants';
import { EmailQueueService } from './email-queue.service';
import { EmailProcessor } from './email.processor';
import { EMAIL_ENQUEUER } from './email-enqueuer';
import { redisOptions } from '../../config/redis';

/**
 * Sends email in the background with retries. With QUEUE_DISABLED=true (dev /
 * tests) nothing connects to Redis and callers send immediately instead.
 */
@Global()
@Module({})
export class QueueModule {
  static forRoot(): DynamicModule {
    const wrappers: Provider[] = [
      EmailQueueService,
      { provide: EMAIL_ENQUEUER, useExisting: EmailQueueService },
    ];
    const wrapperExports = [EmailQueueService, EMAIL_ENQUEUER];

    if (isQueueDisabled()) {
      return { module: QueueModule, providers: wrappers, exports: wrapperExports };
    }

    return {
      module: QueueModule,
      imports: [
        BullModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({ connection: redisOptions(config) }),
        }),
        BullModule.registerQueueAsync({
          name: EMAIL_QUEUE,
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            defaultJobOptions: DEFAULT_JOB_OPTIONS,
            // Adding fails at once when Redis is down, so the email is sent directly instead of waiting.
            connection: { ...redisOptions(config), enableOfflineQueue: false },
          }),
        }),
      ],
      providers: [...wrappers, EmailProcessor],
      exports: wrapperExports,
    };
  }
}
