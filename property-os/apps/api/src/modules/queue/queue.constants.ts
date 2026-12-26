/** BullMQ queue names used across the app. */
export const EMAIL_QUEUE = 'email';
export const CHANNEL_SYNC_QUEUE = 'channel-sync';

/** Job names. */
export const EMAIL_SEND_JOB = 'send';
export const CHANNEL_SYNC_JOB = 'sync-channel';

/** Default job options: retry with exponential backoff, keep history bounded. */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 5000 },
  removeOnComplete: 1000,
  removeOnFail: 5000,
};

/** True when queues should be bypassed (dev / tests without a worker). */
export function isQueueDisabled(): boolean {
  return String(process.env.QUEUE_DISABLED).toLowerCase() === 'true';
}
