export const EMAIL_QUEUE = 'email';
export const EMAIL_SEND_JOB = 'send';

/** Emails hold guest details and sign-in links, so finished jobs are not kept. */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 5000 },
  removeOnComplete: true,
  removeOnFail: { age: 24 * 60 * 60, count: 1000 },
};

/** True when queues should be bypassed (dev / tests without a worker). */
export function isQueueDisabled(): boolean {
  return String(process.env.QUEUE_DISABLED).toLowerCase() === 'true';
}
