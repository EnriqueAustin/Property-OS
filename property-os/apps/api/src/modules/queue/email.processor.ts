import { Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { EMAIL_QUEUE } from './queue.constants';
import type { EmailJobData } from './email-enqueuer';
import { EmailProvider } from '../notifications/providers/email.provider';
import { maskEmail } from '../notifications/providers/mask-email';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Performs the actual Resend send for queued email jobs. EmailProvider is
 * resolved lazily via ModuleRef so the queue module does not need to import
 * (and create a cycle with) the notifications module.
 *
 * A thrown error causes BullMQ to retry with the configured exponential
 * backoff.
 */
@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailProcessor.name);

  constructor(private readonly moduleRef: ModuleRef) {
    super();
  }

  async process(job: Job<EmailJobData>): Promise<void> {
    const emailProvider = this.moduleRef.get(EmailProvider, { strict: false });
    const result = await emailProvider.sendNow(job.data);
    // attemptsMade counts finished attempts, so the current one is not in it yet.
    const lastTry = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    if (job.data.notificationId && (result.success || lastTry)) {
      const notifications = this.moduleRef.get(NotificationsService, { strict: false });
      await notifications
        .recordEmailOutcome(job.data.notificationId, result)
        .catch((err) => this.logger.error({ err }, 'Could not record an email outcome'));
    }
    if (!result.success) {
      if (lastTry) {
        this.logger.error(`Gave up on "${job.data.subject}" to ${maskEmail(job.data.to)}: ${result.error}`);
      }
      throw new Error(result.error || 'Email send failed');
    }
  }
}
