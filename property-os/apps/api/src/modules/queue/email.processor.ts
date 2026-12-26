import { Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { EMAIL_QUEUE } from './queue.constants';
import type { EmailJobData } from './email-enqueuer';
import { EmailProvider } from '../notifications/providers/email.provider';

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
    if (!result.success) {
      // Surface as a failure so BullMQ retries.
      throw new Error(result.error || 'Email send failed');
    }
  }
}
