import {
  HttpException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { ILike, Not, Repository } from 'typeorm';
import { ChannexClient } from './channex.client';
import {
  ChannexAvailabilityValue,
  ChannexRestrictionValue,
  ChannexRevisionAttributes,
  ChannexResource,
} from './channex.types';
import { Channel, ChannelStatus, ChannelType } from '../entities/channel.entity';
import { ChannelMapping } from '../entities/channel-mapping.entity';
import { SyncLog, SyncDirection, SyncStatus } from '../entities/sync-log.entity';
import {
  ChannexRevision,
  ChannexRevisionProcessing,
} from '../entities/channex-revision.entity';
import { Room } from '../../inventory/entities/room.entity';
import { RoomType } from '../../inventory/entities/room-type.entity';
import {
  RoomAvailability,
  AvailabilityStatus,
} from '../../inventory/entities/room-availability.entity';
import { Property } from '../../properties/entities/property.entity';
import { BookingsService } from '../../bookings/bookings.service';
import { Booking, BookingStatus } from '../../bookings/entities/booking.entity';

const FULL_SYNC_DAYS = 365;

/** Map a Channex OTA name onto a PropertyOS booking source the DTO accepts. */
function mapOtaToSource(otaName?: string): string {
  const n = (otaName || '').toLowerCase();
  if (n.includes('booking')) return 'booking_com';
  if (n.includes('airbnb')) return 'airbnb';
  if (n.includes('expedia')) return 'expedia';
  return 'manual';
}

type RevisionOutcome = 'imported' | 'cancelled' | 'skipped' | 'conflict' | 'failed';

@Injectable()
export class ChannexService {
  private readonly logger = new Logger(ChannexService.name);

  constructor(
    private readonly client: ChannexClient,
    private readonly config: ConfigService,
    private readonly bookingsService: BookingsService,
    @InjectRepository(Channel)
    private readonly channelsRepo: Repository<Channel>,
    @InjectRepository(ChannelMapping)
    private readonly mappingsRepo: Repository<ChannelMapping>,
    @InjectRepository(SyncLog)
    private readonly syncLogsRepo: Repository<SyncLog>,
    @InjectRepository(ChannexRevision)
    private readonly revisionsRepo: Repository<ChannexRevision>,
    @InjectRepository(Room)
    private readonly roomsRepo: Repository<Room>,
    @InjectRepository(RoomType)
    private readonly roomTypesRepo: Repository<RoomType>,
    @InjectRepository(RoomAvailability)
    private readonly availabilityRepo: Repository<RoomAvailability>,
    @InjectRepository(Property)
    private readonly propertiesRepo: Repository<Property>,
  ) {}

  // --- Channel helpers ------------------------------------------------------

  private async getChannexChannel(
    channelId: string,
    propertyId: string,
  ): Promise<Channel> {
    const channel = await this.channelsRepo.findOne({
      where: { id: channelId, property_id: propertyId, type: ChannelType.CHANNEX },
      relations: ['mappings'],
    });
    if (!channel) throw new NotFoundException('Channex channel not found');
    return channel;
  }

  // --- Provisioning ---------------------------------------------------------

  /**
   * All properties share one Channex account, so Channex will confirm any id in
   * it. An id linked elsewhere gets the answer an unknown id would.
   */
  private async assertLinkable(channexPropertyId: string, propertyId: string): Promise<void> {
    const linkedElsewhere =
      !isUUID(channexPropertyId) ||
      (await this.channelsRepo.existsBy({
        channex_property_id: ILike(channexPropertyId),
        property_id: Not(propertyId),
      }));
    if (linkedElsewhere) throw new NotFoundException('Channex property not found');
  }

  /**
   * Create a Channex property for this PropertyOS property (or link an existing
   * one when `channexPropertyId` is supplied), storing the id on the channel.
   */
  async provisionProperty(
    channelId: string,
    propertyId: string,
    channexPropertyId?: string,
  ): Promise<{ channexPropertyId: string; created: boolean }> {
    if (!this.client.isConfigured()) {
      throw new BadRequestException(
        'Channex is not configured on this server (CHANNEX_API_KEY missing).',
      );
    }
    const channel = await this.getChannexChannel(channelId, propertyId);

    if (channexPropertyId) {
      await this.assertLinkable(channexPropertyId, propertyId);
      // Link an existing Channex property; verify it is reachable.
      await this.client.getProperty(channexPropertyId).catch((err: Error) => {
        if (/HTTP 40[34]\)/.test(err.message)) {
          throw new NotFoundException('Channex property not found');
        }
        throw err;
      });
      channel.channex_property_id = channexPropertyId;
      channel.status = ChannelStatus.ACTIVE;
      await this.channelsRepo.save(channel);
      return { channexPropertyId, created: false };
    }

    const property = await this.propertiesRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    const res = await this.client.createProperty({
      title: property.name,
      currency: (property as any).currency || 'ZAR',
      email: (property as any).email || undefined,
      phone: (property as any).phone || undefined,
      country: (property as any).country || 'ZA',
      city: (property as any).city || undefined,
      address: (property as any).address || undefined,
      timezone: (property as any).timezone || 'Africa/Johannesburg',
    });

    channel.channex_property_id = res.data.id;
    channel.status = ChannelStatus.ACTIVE;
    await this.channelsRepo.save(channel);
    return { channexPropertyId: res.data.id, created: true };
  }

  /**
   * Create Channex room types + a primary rate plan for every mapped PropertyOS
   * room type that is not yet linked, storing the Channex ids on the mapping.
   */
  async provisionMappings(
    channelId: string,
    propertyId: string,
  ): Promise<{ provisioned: number }> {
    const channel = await this.getChannexChannel(channelId, propertyId);
    if (!channel.channex_property_id) {
      throw new BadRequestException(
        'Link the Channex property first, then provision room types.',
      );
    }

    let provisioned = 0;
    for (const mapping of channel.mappings || []) {
      if (mapping.channex_room_type_id && mapping.channex_rate_plan_id) continue;

      const roomType = await this.roomTypesRepo.findOne({
        where: { id: mapping.room_type_id, property_id: propertyId },
      });
      if (!roomType) continue;

      const roomCount = await this.roomsRepo.count({
        where: { room_type_id: roomType.id, is_active: true },
      });

      if (!mapping.channex_room_type_id) {
        const rt = await this.client.createRoomType({
          title: roomType.name,
          property_id: channel.channex_property_id,
          count_of_rooms: roomCount || 1,
          occ_adults: (roomType as any).max_occupancy || 2,
        });
        mapping.channex_room_type_id = rt.data.id;
        mapping.external_room_id = rt.data.id;
      }

      if (!mapping.channex_rate_plan_id) {
        const rp = await this.client.createRatePlan({
          title: `${roomType.name} - Standard`,
          property_id: channel.channex_property_id,
          room_type_id: mapping.channex_room_type_id,
          currency: 'ZAR',
          sell_mode: 'per_room',
          rate_mode: 'manual',
        });
        mapping.channex_rate_plan_id = rp.data.id;
        mapping.external_listing_id = rp.data.id;
      }

      await this.mappingsRepo.save(mapping);
      provisioned++;
    }

    return { provisioned };
  }

  // --- ARI push -------------------------------------------------------------

  /** Push availability + rates for the next 365 days for all mapped room types. */
  async fullSync(channelId: string, propertyId: string): Promise<SyncLog> {
    const channel = await this.getChannexChannel(channelId, propertyId);
    const from = new Date();
    const to = new Date();
    to.setDate(to.getDate() + FULL_SYNC_DAYS);
    return this.pushAri(channel, this.toDateStr(from), this.toDateStr(to), 'full_sync');
  }

  /**
   * Recompute and push ARI for a single room type over a date window. Used by
   * the event listener when a booking changes availability.
   */
  async pushRoomTypeWindow(
    channel: Channel,
    roomTypeId: string,
    dateFrom: string,
    dateTo: string,
  ): Promise<SyncLog> {
    return this.pushAri(channel, dateFrom, dateTo, 'booking_event', roomTypeId);
  }

  private async pushAri(
    channel: Channel,
    dateFrom: string,
    dateTo: string,
    trigger: string,
    onlyRoomTypeId?: string,
  ): Promise<SyncLog> {
    const start = Date.now();
    const log = this.syncLogsRepo.create({
      channel_id: channel.id,
      direction: SyncDirection.EXPORT,
      status: SyncStatus.SUCCESS,
    });

    try {
      if (!channel.channex_property_id) {
        throw new Error('Channex property not linked for this channel');
      }
      if (!this.client.isConfigured()) {
        throw new Error('Channex is not configured (CHANNEX_API_KEY missing)');
      }

      const mappings = (channel.mappings || []).filter(
        (m) =>
          m.is_active &&
          m.channex_room_type_id &&
          m.channex_rate_plan_id &&
          (!onlyRoomTypeId || m.room_type_id === onlyRoomTypeId),
      );

      const availabilityValues: ChannexAvailabilityValue[] = [];
      const restrictionValues: ChannexRestrictionValue[] = [];
      const dates = this.dateRangeInclusive(dateFrom, dateTo);

      for (const mapping of mappings) {
        const roomType = await this.roomTypesRepo.findOne({
          where: { id: mapping.room_type_id },
        });
        if (!roomType) continue;

        const availByDate = await this.computeAvailabilityByDate(
          mapping.room_type_id,
          dates,
        );
        const baseRate = this.effectiveRate(channel, mapping, Number(roomType.base_price));

        if (mapping.sync_availability) {
          for (const range of this.compressRanges(dates, (d) => availByDate.get(d) ?? 0)) {
            availabilityValues.push({
              property_id: channel.channex_property_id,
              room_type_id: mapping.channex_room_type_id,
              date_from: range.from,
              date_to: range.to,
              availability: range.value,
            });
          }
        }

        if (mapping.sync_rates) {
          // Flat rate across the window for now; rate periods are a follow-up.
          restrictionValues.push({
            property_id: channel.channex_property_id,
            rate_plan_id: mapping.channex_rate_plan_id,
            date_from: dateFrom,
            date_to: dateTo,
            rate: baseRate,
          });
        }
      }

      let updates = 0;
      if (availabilityValues.length) {
        const r = await this.client.updateAvailability(availabilityValues);
        updates += r.sent;
      }
      if (restrictionValues.length) {
        const r = await this.client.updateRestrictions(restrictionValues);
        updates += r.sent;
      }

      log.availability_updates = updates;
      log.details = { trigger, dateFrom, dateTo, roomTypes: mappings.length };

      channel.last_sync_at = new Date();
      channel.last_sync_error = null as any;
      if (channel.status === ChannelStatus.ERROR) channel.status = ChannelStatus.ACTIVE;
      await this.channelsRepo.save(channel);
    } catch (err: any) {
      log.status = SyncStatus.FAILED;
      log.error_message = err.message;
      channel.last_sync_error = err.message;
      channel.status = ChannelStatus.ERROR;
      await this.channelsRepo.save(channel);
      this.logger.error(`Channex ARI push failed for channel ${channel.id}: ${err.message}`);
    }

    log.duration_ms = Date.now() - start;
    return this.syncLogsRepo.save(log);
  }

  /** available rooms = active rooms of type - rooms blocked/booked on that date. */
  private async computeAvailabilityByDate(
    roomTypeId: string,
    dates: string[],
  ): Promise<Map<string, number>> {
    const total = await this.roomsRepo.count({
      where: { room_type_id: roomTypeId, is_active: true },
    });

    const rows = await this.availabilityRepo
      .createQueryBuilder('a')
      .select('a.date', 'date')
      .addSelect('COUNT(DISTINCT a.room_id)', 'taken')
      .innerJoin('a.room', 'r')
      .where('r.room_type_id = :roomTypeId', { roomTypeId })
      .andWhere('r.is_active = true')
      .andWhere('a.date IN (:...dates)', { dates })
      .andWhere('a.status != :available', { available: AvailabilityStatus.AVAILABLE })
      .groupBy('a.date')
      .getRawMany();

    const takenByDate = new Map<string, number>();
    for (const row of rows) {
      const key =
        row.date instanceof Date ? this.toDateStr(row.date) : String(row.date).slice(0, 10);
      takenByDate.set(key, Number(row.taken));
    }

    const result = new Map<string, number>();
    for (const d of dates) {
      result.set(d, Math.max(0, total - (takenByDate.get(d) ?? 0)));
    }
    return result;
  }

  private effectiveRate(
    channel: Channel,
    mapping: ChannelMapping,
    basePrice: number,
  ): number {
    if (mapping.rate_override != null) return Number(mapping.rate_override);
    const markup = Number(channel.rate_markup_percent || 0);
    return Math.round(basePrice * (1 + markup / 100) * 100) / 100;
  }

  // --- Pull bookings (polling fallback) -------------------------------------

  /** Poll the Channex booking-revisions feed and process each new revision. */
  async pollRevisions(channelId: string, propertyId: string): Promise<SyncLog> {
    const channel = await this.getChannexChannel(channelId, propertyId);
    const start = Date.now();
    const log = this.syncLogsRepo.create({
      channel_id: channel.id,
      direction: SyncDirection.IMPORT,
      status: SyncStatus.SUCCESS,
    });

    try {
      if (!channel.channex_property_id) {
        throw new Error('Channex property not linked for this channel');
      }
      const feed = await this.client.getBookingRevisionsFeed(channel.channex_property_id);
      let imported = 0;
      let conflicts = 0;
      let failed = 0;

      for (const resource of feed.data || []) {
        const outcome = await this.processRevision(channel, resource);
        if (outcome === 'imported' || outcome === 'cancelled') imported++;
        if (outcome === 'conflict') conflicts++;

        if (outcome === 'failed') {
          failed++;
          continue; // unacknowledged, so Channex offers it again on the next poll
        }

        // Acknowledge so Channex drops it from the feed (best-effort).
        const revId = resource.attributes.revision_id || resource.id;
        try {
          await this.client.ackBookingRevision(revId);
        } catch (ackErr: any) {
          this.logger.warn(`Failed to ack Channex revision ${revId}: ${ackErr.message}`);
        }
      }

      log.bookings_imported = imported;
      log.conflicts_found = conflicts;
      if (failed) {
        log.status = SyncStatus.FAILED;
        log.error_message = `${failed} booking update(s) could not be saved and will be tried again`;
      }
      channel.last_sync_at = new Date();
      await this.channelsRepo.save(channel);
    } catch (err: any) {
      log.status = SyncStatus.FAILED;
      log.error_message = err.message;
      this.logger.error(`Channex revision poll failed for channel ${channel.id}: ${err.message}`);
    }

    log.duration_ms = Date.now() - start;
    return this.syncLogsRepo.save(log);
  }

  // --- Webhook --------------------------------------------------------------

  /** Called by the webhook controller after the shared-secret check passes. */
  async handleWebhook(
    propertyId: string | undefined,
  ): Promise<{ processed: number }> {
    // Channex webhooks notify that *something* changed; we re-pull the feed to
    // get the authoritative revision list rather than trusting the webhook body.
    const channels = await this.channelsRepo.find({
      where: {
        type: ChannelType.CHANNEX,
        ...(propertyId ? { property_id: propertyId } : {}),
      },
      relations: ['mappings'],
    });

    let processed = 0;
    for (const channel of channels) {
      if (!channel.channex_property_id) continue;
      const log = await this.pollRevisions(channel.id, channel.property_id);
      processed += log.bookings_imported;
    }
    return { processed };
  }

  // --- Revision processing (idempotent) -------------------------------------

  async processRevision(
    channel: Channel,
    resource: ChannexResource<ChannexRevisionAttributes>,
  ): Promise<RevisionOutcome> {
    const attrs = resource.attributes;
    const revisionId = attrs.revision_id || resource.id;

    // Idempotency: claim the revision id. If it already exists, skip.
    const existing = await this.revisionsRepo.findOne({ where: { revision_id: revisionId } });
    if (existing && existing.processing_status === ChannexRevisionProcessing.PROCESSED) {
      return 'skipped';
    }

    const ledger =
      existing ||
      this.revisionsRepo.create({
        revision_id: revisionId,
        channex_booking_id: attrs.unique_id,
        property_id: channel.property_id,
        channel_id: channel.id,
        revision_status: attrs.status,
        processing_status: ChannexRevisionProcessing.PENDING,
      });

    try {
      let outcome: 'imported' | 'cancelled' | 'skipped' | 'conflict';

      if (attrs.status === 'cancelled') {
        outcome = await this.applyCancellation(channel, attrs);
      } else {
        outcome = await this.applyNewOrModified(channel, attrs, ledger);
      }

      ledger.processing_status =
        outcome === 'conflict'
          ? ChannexRevisionProcessing.FAILED
          : ChannexRevisionProcessing.PROCESSED;
      if (outcome === 'conflict') {
        ledger.error_message = 'Overbooking / no available room for Channex reservation';
      }
      await this.revisionsRepo.save(ledger);
      return outcome;
    } catch (err: any) {
      ledger.processing_status = ChannexRevisionProcessing.FAILED;
      ledger.error_message = err.message;
      await this.revisionsRepo.save(ledger);
      this.logger.error(
        `Failed to process Channex revision ${revisionId}: ${err.message}`,
      );
      return 'failed';
    }
  }

  private async applyNewOrModified(
    channel: Channel,
    attrs: ChannexRevisionAttributes,
    ledger: ChannexRevision,
  ): Promise<'imported' | 'cancelled' | 'conflict'> {
    // If we already created a booking for this reservation (an earlier revision),
    // a "modified" revision cancels the old one and creates a fresh one.
    const prior = await this.revisionsRepo.findOne({
      where: {
        channex_booking_id: attrs.unique_id,
        property_id: channel.property_id, // N8: tenant-scoped
        processing_status: ChannexRevisionProcessing.PROCESSED,
      },
      order: { created_at: 'DESC' },
    });
    if (prior?.booking_id) {
      await this.safeCancelBooking(prior.booking_id, channel.property_id, 'Modified via Channel');
    }

    const room = attrs.rooms?.[0];
    const checkIn = attrs.arrival_date || room?.checkin_date;
    const checkOut = attrs.departure_date || room?.checkout_date;
    if (!checkIn || !checkOut) {
      throw new Error('Channex revision is missing arrival/departure dates');
    }

    // Resolve the PropertyOS room type from the Channex room type id on the room.
    const mapping = this.resolveMapping(channel, room?.room_type_id, room?.rate_plan_id);
    if (!mapping) {
      throw new Error('No PropertyOS room-type mapping for this Channex reservation');
    }

    const availableRoom = await this.findAvailableRoom(mapping.room_type_id, checkIn, checkOut);
    if (!availableRoom) {
      // Overbooking: GiST constraint would reject this. Record and report.
      this.logger.warn(
        `Channex overbooking: no available ${mapping.room_type_id} room for ${checkIn}..${checkOut} (reservation ${attrs.unique_id})`,
      );
      return 'conflict';
    }

    const guestName = [attrs.customer?.name, attrs.customer?.surname]
      .filter(Boolean)
      .join(' ')
      .trim() || 'Channel Guest';
    const [firstName, ...rest] = guestName.split(' ');

    try {
      const created = await this.bookingsService.createBooking({
        propertyId: channel.property_id,
        roomId: availableRoom.id,
        checkIn,
        checkOut,
        guest: {
          firstName: firstName || 'Channel',
          lastName: rest.join(' ') || 'Guest',
          email: attrs.customer?.mail || undefined,
          phone: attrs.customer?.phone || undefined,
          country: attrs.customer?.country || undefined,
        },
        guestCount:
          (room?.occupancy?.adults || 0) + (room?.occupancy?.children || 0) || 1,
        source: mapOtaToSource(attrs.ota_name),
        specialRequests: attrs.notes || undefined,
        internalNotes: `Channex ${attrs.ota_name || 'OTA'} ref ${attrs.ota_reservation_code || attrs.unique_id}`,
      } as any);

      const booking = Array.isArray(created) ? created[0] : created;
      ledger.booking_id = booking?.id;
      return 'imported';
    } catch (err: any) {
      // Only a refusal by the booking rules is a conflict; anything else may work next time.
      if (!(err instanceof HttpException)) throw err;
      this.logger.warn(
        `Channex booking create rejected (reservation ${attrs.unique_id}): ${err.message}`,
      );
      return 'conflict';
    }
  }

  private async applyCancellation(
    channel: Channel,
    attrs: ChannexRevisionAttributes,
  ): Promise<'cancelled' | 'skipped'> {
    const prior = await this.revisionsRepo.findOne({
      where: {
        channex_booking_id: attrs.unique_id,
        property_id: channel.property_id, // N8: tenant-scoped
        processing_status: ChannexRevisionProcessing.PROCESSED,
      },
      order: { created_at: 'DESC' },
    });
    if (!prior?.booking_id) return 'skipped';
    const ok = await this.safeCancelBooking(
      prior.booking_id,
      channel.property_id,
      'Cancelled via Channel',
    );
    return ok ? 'cancelled' : 'skipped';
  }

  private async safeCancelBooking(
    bookingId: string,
    propertyId: string,
    reason: string,
  ): Promise<boolean> {
    try {
      await this.bookingsService.cancelBooking(bookingId, { reason }, propertyId);
      return true;
    } catch (err: any) {
      // Already cancelled / checked out / invalid transition — not fatal.
      this.logger.warn(`Channex cancel of booking ${bookingId} skipped: ${err.message}`);
      return false;
    }
  }

  private resolveMapping(
    channel: Channel,
    channexRoomTypeId?: string,
    channexRatePlanId?: string,
  ): ChannelMapping | undefined {
    const mappings = channel.mappings || [];
    if (channexRoomTypeId) {
      const m = mappings.find((x) => x.channex_room_type_id === channexRoomTypeId);
      if (m) return m;
    }
    if (channexRatePlanId) {
      const m = mappings.find((x) => x.channex_rate_plan_id === channexRatePlanId);
      if (m) return m;
    }
    // Fall back to the only mapping if unambiguous.
    return mappings.length === 1 ? mappings[0] : undefined;
  }

  private async findAvailableRoom(
    roomTypeId: string,
    checkIn: string,
    checkOut: string,
  ): Promise<Room | null> {
    const rooms = await this.roomsRepo.find({
      where: { room_type_id: roomTypeId, is_active: true },
    });
    const dates = this.dateRangeExclusiveEnd(checkIn, checkOut);
    if (dates.length === 0) return null;

    for (const room of rooms) {
      const conflicts = await this.availabilityRepo
        .createQueryBuilder('a')
        .where('a.room_id = :roomId', { roomId: room.id })
        .andWhere('a.date IN (:...dates)', { dates })
        .andWhere('a.status != :available', { available: AvailabilityStatus.AVAILABLE })
        .getCount();
      if (conflicts === 0) return room;
    }
    return null;
  }

  // --- Sync logs ------------------------------------------------------------

  async getSyncLogs(channelId: string, propertyId: string, limit = 20): Promise<SyncLog[]> {
    await this.getChannexChannel(channelId, propertyId);
    return this.syncLogsRepo.find({
      where: { channel_id: channelId },
      order: { created_at: 'DESC' },
      take: limit,
    });
  }

  // --- date helpers ---------------------------------------------------------

  private toDateStr(d: Date): string {
    return d.toISOString().split('T')[0]!;
  }

  /** Inclusive of both ends. */
  private dateRangeInclusive(from: string, to: string): string[] {
    const dates: string[] = [];
    const end = new Date(to);
    for (let d = new Date(from); d <= end; d.setDate(d.getDate() + 1)) {
      dates.push(this.toDateStr(d));
    }
    return dates;
  }

  /** check-in .. check-out, excluding the checkout night. */
  private dateRangeExclusiveEnd(checkIn: string, checkOut: string): string[] {
    const dates: string[] = [];
    const end = new Date(checkOut);
    for (let d = new Date(checkIn); d < end; d.setDate(d.getDate() + 1)) {
      dates.push(this.toDateStr(d));
    }
    return dates;
  }

  /** Compress a per-date value series into contiguous [from,to,value] ranges. */
  private compressRanges(
    dates: string[],
    valueOf: (d: string) => number,
  ): Array<{ from: string; to: string; value: number }> {
    const ranges: Array<{ from: string; to: string; value: number }> = [];
    for (const d of dates) {
      const v = valueOf(d);
      const last = ranges[ranges.length - 1];
      if (last && last.value === v) {
        last.to = d;
      } else {
        ranges.push({ from: d, to: d, value: v });
      }
    }
    return ranges;
  }
}
