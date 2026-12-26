import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  EMAIL_QUEUE,
  EMAIL_SEND_JOB,
  DEFAULT_JOB_OPTIONS,
  isQueueDisabled,
} from './queue.constants';
import { EmailEnqueuer, EmailJobData } from './email-enqueuer';
import { maskEmail } from '../notifications/providers/mask-email';

export type { EmailJobData } from './email-enqueuer';

/**
 * Thin wrapper around the BullMQ `email` queue so EmailProvider can enqueue
 * without depending on BullMQ internals. When the queue is disabled or
 * unavailable, `enqueue` reports failure and the caller falls back to a
 * synchronous send.
 */
@Injectable()
export class EmailQueueService implements EmailEnqueuer {
  private readonly logger = new Logger(EmailQueueService.name);

  constructor(
    @Optional() @InjectQueue(EMAIL_QUEUE) private readonly queue?: Queue,
  ) {}

  get enabled(): boolean {
    return !isQueueDisabled() && !!this.queue;
  }

  /** Enqueue an email send. Returns true if the job was queued. */
  async enqueue(data: EmailJobData): Promise<boolean> {
    if (!this.enabled || !this.queue) return false;
    try {
      await this.queue.add(EMAIL_SEND_JOB, data, DEFAULT_JOB_OPTIONS);
      return true;
    } catch (err: any) {
      this.logger.warn(`Failed to enqueue email to ${maskEmail(data.to)}: ${err?.message ?? err}`);
      return false;
    }
  }
}
