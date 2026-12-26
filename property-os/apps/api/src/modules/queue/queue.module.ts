import { DynamicModule, Global, Module, Provider } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import {
  EMAIL_QUEUE,
  CHANNEL_SYNC_QUEUE,
  DEFAULT_JOB_OPTIONS,
  isQueueDisabled,
} from './queue.constants';
import { EmailQueueService } from './email-queue.service';
import { ChannelSyncQueueService } from './channel-sync-queue.service';
import { EmailProcessor } from './email.processor';
import { ChannelSyncProcessor } from './channel-sync.processor';
import { EMAIL_ENQUEUER } from './email-enqueuer';

/**
 * BullMQ-backed queues for email delivery and channel sync (audit P1 — move
 * email/WhatsApp sending and channel sync to a queue with retries).
 *
 * When QUEUE_DISABLED=true (dev / tests), the BullMQ connection, queues and
 * processors are omitted entirely; the queue wrapper services still exist but
 * report themselves as disabled so callers fall back to synchronous work.
 */
@Global()
@Module({})
export class QueueModule {
  static forRoot(): DynamicModule {
    const wrappers: Provider[] = [
      EmailQueueService,
      ChannelSyncQueueService,
      // Bind the decoupling token so EmailProvider (which only knows the
      // EMAIL_ENQUEUER interface) resolves to the real queue service.
      { provide: EMAIL_ENQUEUER, useExisting: EmailQueueService },
    ];
    const wrapperExports = [EmailQueueService, ChannelSyncQueueService, EMAIL_ENQUEUER];

    if (isQueueDisabled()) {
      return {
        module: QueueModule,
        providers: wrappers,
        exports: wrapperExports,
      };
    }

    return {
      module: QueueModule,
      imports: [
        BullModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            connection: {
              host: config.get<string>('REDIS_HOST', 'localhost'),
              port: config.get<number>('REDIS_PORT', 16379),
              password: config.get<string>('REDIS_PASSWORD') || undefined,
            },
          }),
        }),
        BullModule.registerQueue(
          { name: EMAIL_QUEUE, defaultJobOptions: DEFAULT_JOB_OPTIONS },
          { name: CHANNEL_SYNC_QUEUE, defaultJobOptions: DEFAULT_JOB_OPTIONS },
        ),
      ],
      providers: [
        ...wrappers,
        EmailProcessor,
        ChannelSyncProcessor,
      ],
      exports: wrapperExports,
    };
  }
}
