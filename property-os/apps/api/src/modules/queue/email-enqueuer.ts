/**
 * Decoupling seam between EmailProvider and the BullMQ-backed queue.
 *
 * EmailProvider depends only on this interface + token (a type-only import),
 * so it never pulls the BullMQ runtime into modules/tests that merely send
 * email. QueueModule binds EMAIL_ENQUEUER to the real EmailQueueService.
 */

export const EMAIL_ENQUEUER = 'EMAIL_ENQUEUER';

export interface EmailJobData {
  to: string;
  subject: string;
  html: string;
  from?: string;
  notificationId?: string;
}

export interface EmailEnqueuer {
  /** Whether the queue is wired up and enabled. */
  readonly enabled: boolean;
  /** Enqueue an email send. Resolves true if the job was queued. */
  enqueue(data: EmailJobData): Promise<boolean>;
}
