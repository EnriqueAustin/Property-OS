import { Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { CHANNEL_SYNC_QUEUE } from './queue.constants';
import type { ChannelSyncJobData } from './channel-sync-queue.service';
import { ChannelsService } from '../channels/channels.service';

/**
 * Runs a single channel's iCal import. ChannelsService is resolved lazily via
 * ModuleRef to avoid a module import cycle. Errors bubble up so BullMQ retries
 * with exponential backoff.
 */
@Processor(CHANNEL_SYNC_QUEUE)
export class ChannelSyncProcessor extends WorkerHost {
  private readonly logger = new Logger(ChannelSyncProcessor.name);

  constructor(private readonly moduleRef: ModuleRef) {
    super();
  }

  async process(job: Job<ChannelSyncJobData>): Promise<void> {
    const channelsService = this.moduleRef.get(ChannelsService, { strict: false });
    await channelsService.syncICalImport(job.data.channelId, job.data.propertyId);
  }
}
