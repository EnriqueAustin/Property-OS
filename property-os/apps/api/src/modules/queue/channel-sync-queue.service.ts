import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  CHANNEL_SYNC_QUEUE,
  CHANNEL_SYNC_JOB,
  DEFAULT_JOB_OPTIONS,
  isQueueDisabled,
} from './queue.constants';

export interface ChannelSyncJobData {
  channelId: string;
  propertyId?: string;
}

/**
 * Wrapper around the BullMQ `channel-sync` queue. Lets the channel sync cron
 * (or anything else) hand off per-channel iCal imports to a worker with
 * retries/backoff instead of doing them inline on the scheduler tick.
 */
@Injectable()
export class ChannelSyncQueueService {
  private readonly logger = new Logger(ChannelSyncQueueService.name);

  constructor(
    @Optional() @InjectQueue(CHANNEL_SYNC_QUEUE) private readonly queue?: Queue,
  ) {}

  get enabled(): boolean {
    return !isQueueDisabled() && !!this.queue;
  }

  /** Enqueue an iCal import for a single channel. Returns true if queued. */
  async enqueueChannel(data: ChannelSyncJobData): Promise<boolean> {
    if (!this.enabled || !this.queue) return false;
    try {
      // De-duplicate in-flight syncs per channel with a stable jobId.
      await this.queue.add(CHANNEL_SYNC_JOB, data, {
        ...DEFAULT_JOB_OPTIONS,
        jobId: `channel-sync:${data.channelId}`,
      });
      return true;
    } catch (err: any) {
      this.logger.warn(
        `Failed to enqueue channel sync for ${data.channelId}: ${err?.message ?? err}`,
      );
      return false;
    }
  }
}
