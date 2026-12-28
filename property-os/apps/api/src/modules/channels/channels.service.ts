import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { runSerializable } from '../../common/serializable';
import { generateBookingReference } from '../bookings/booking-reference';
import { PricingService } from '../pricing/pricing.service';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, In, Like, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { Channel, ChannelStatus, ChannelType } from './entities/channel.entity';
import { ChannelMapping } from './entities/channel-mapping.entity';
import { SyncLog, SyncDirection, SyncStatus } from './entities/sync-log.entity';
import { ICalService, ICalEvent } from './ical.service';
import { Booking, BookingSource, BookingStatus } from '../bookings/entities/booking.entity';
import {
  BOOKING_EVENTS,
  BookingCancelledEvent,
  BookingCreatedEvent,
} from '../bookings/events/booking.events';
import { Room } from '../inventory/entities/room.entity';
import { RoomType } from '../inventory/entities/room-type.entity';
import { RoomAvailability, AvailabilityStatus } from '../inventory/entities/room-availability.entity';
import { Guest } from '../bookings/entities/guest.entity';
import { CreateChannelDto } from './dto/create-channel.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';
import {
  CreateChannelMappingDto,
  UpdateChannelMappingDto,
} from './dto/channel-mapping.dto';
import { safeFetch } from '../../common/security/safe-fetch';

const CHANNEL_TO_SOURCE: Record<ChannelType, BookingSource> = {
  [ChannelType.BOOKING_COM]: BookingSource.BOOKING_COM,
  [ChannelType.AIRBNB]: BookingSource.AIRBNB,
  [ChannelType.EXPEDIA]: BookingSource.EXPEDIA,
  [ChannelType.LEKKESLAAP]: BookingSource.LEKKESLAAP,
  [ChannelType.SAFARINOW]: BookingSource.SAFARINOW,
  // Free-text varchar(30) column; 'ical' keeps imported feeds out of 'manual'.
  [ChannelType.ICAL]: 'ical' as BookingSource,
  [ChannelType.CHANNEX]: BookingSource.MANUAL,
};

@Injectable()
export class ChannelsService {
  private static readonly BLOCK_SUMMARY =
    /not available|unavailable|blocked|closed|owner|maintenance/i;

  private readonly logger = new Logger(ChannelsService.name);

  constructor(
    @InjectRepository(Channel)
    private channelsRepo: Repository<Channel>,
    @InjectRepository(ChannelMapping)
    private mappingsRepo: Repository<ChannelMapping>,
    @InjectRepository(SyncLog)
    private syncLogsRepo: Repository<SyncLog>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(Room)
    private roomsRepo: Repository<Room>,
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
    @InjectRepository(RoomAvailability)
    private availabilityRepo: Repository<RoomAvailability>,
    @InjectRepository(Guest)
    private guestsRepo: Repository<Guest>,
    private dataSource: DataSource,
    private eventEmitter: EventEmitter2,
    private icalService: ICalService,
    @Optional() private pricingService?: PricingService,
  ) {}

  // --- Channel CRUD ---------------------------------------------------------

  async createChannel(
    dto: CreateChannelDto & { propertyId: string },
  ): Promise<Channel> {
    const existing = await this.channelsRepo.findOne({
      where: {
        property_id: dto.propertyId,
        type: dto.type,
        name: dto.name,
      },
    });
    if (existing) throw new ConflictException('Channel with this name already exists');

    const channel = this.channelsRepo.create({
      property_id: dto.propertyId,
      type: dto.type,
      name: dto.name,
      ical_import_url: dto.icalImportUrl,
      commission_percent: dto.commissionPercent ?? 0,
      rate_markup_percent: dto.rateMarkupPercent ?? 0,
      sync_interval_minutes: dto.syncIntervalMinutes ?? 15,
      ical_export_token: randomBytes(32).toString('hex'),
    });

    return this.channelsRepo.save(channel);
  }

  /**
   * N9: API-facing shape. Never returns `credentials` (only `has_credentials`)
   * and masks `ical_export_token` to its last 4 chars. The full token is only
   * available via getIcalExportToken (CHANNELS_MANAGE).
   */
  toPublic(channel: Channel): Omit<Channel, 'credentials'> & { has_credentials: boolean } {
    const { credentials, ical_export_token, ...rest } = channel as any;
    return {
      ...rest,
      has_credentials: !!credentials && Object.keys(credentials).length > 0,
      ical_export_token: ical_export_token ? `••••${String(ical_export_token).slice(-4)}` : null,
    };
  }

  async getIcalExportToken(channelId: string, propertyId: string): Promise<{ token: string | null }> {
    const ch = await this.getChannel(channelId, propertyId);
    return { token: ch.ical_export_token ?? null };
  }

  async listChannels(propertyId: string): Promise<Channel[]> {
    return this.channelsRepo.find({
      where: { property_id: propertyId },
      relations: ['mappings', 'mappings.room_type'],
      order: { created_at: 'ASC' },
    });
  }

  async getChannel(channelId: string, propertyId: string): Promise<Channel> {
    const ch = await this.channelsRepo.findOne({
      where: { id: channelId, property_id: propertyId },
      relations: ['mappings', 'mappings.room_type'],
    });
    if (!ch) throw new NotFoundException('Channel not found');
    return ch;
  }

  async updateChannel(
    channelId: string,
    propertyId: string,
    dto: UpdateChannelDto,
  ): Promise<Channel> {
    const ch = await this.getChannel(channelId, propertyId);
    if (dto.name !== undefined) ch.name = dto.name;
    if (dto.status !== undefined) ch.status = dto.status;
    if (dto.icalImportUrl !== undefined) ch.ical_import_url = dto.icalImportUrl;
    if (dto.commissionPercent !== undefined) ch.commission_percent = dto.commissionPercent;
    if (dto.rateMarkupPercent !== undefined) ch.rate_markup_percent = dto.rateMarkupPercent;
    if (dto.syncIntervalMinutes !== undefined) ch.sync_interval_minutes = dto.syncIntervalMinutes;
    return this.channelsRepo.save(ch);
  }

  async deleteChannel(channelId: string, propertyId: string): Promise<void> {
    const ch = await this.getChannel(channelId, propertyId);
    await this.channelsRepo.remove(ch);
  }

  // --- Channel Mappings -----------------------------------------------------

  async addMapping(
    channelId: string,
    propertyId: string,
    dto: CreateChannelMappingDto,
  ): Promise<ChannelMapping> {
    await this.getChannel(channelId, propertyId);

    // Ensure the room type being mapped belongs to the same property.
    const roomType = await this.roomTypesRepo.findOne({
      where: { id: dto.roomTypeId, property_id: propertyId },
    });
    if (!roomType) {
      throw new NotFoundException('Room type not found');
    }

    const existing = await this.mappingsRepo.findOne({
      where: { channel_id: channelId, room_type_id: dto.roomTypeId },
    });
    if (existing) throw new ConflictException('Room type already mapped to this channel');

    const mapping = this.mappingsRepo.create({
      channel_id: channelId,
      room_type_id: dto.roomTypeId,
      external_listing_id: dto.externalListingId,
      external_room_id: dto.externalRoomId,
      rate_override: dto.rateOverride,
      sync_availability: dto.syncAvailability ?? true,
      sync_rates: dto.syncRates ?? true,
    });

    return this.mappingsRepo.save(mapping);
  }

  async updateMapping(
    mappingId: string,
    channelId: string,
    propertyId: string,
    dto: UpdateChannelMappingDto,
  ): Promise<ChannelMapping> {
    const mapping = await this.mappingsRepo.findOne({
      where: { id: mappingId, channel_id: channelId },
      relations: ['channel'],
    });
    if (!mapping || mapping.channel?.property_id !== propertyId) {
      throw new NotFoundException('Mapping not found');
    }

    Object.assign(mapping, {
      ...(dto.externalListingId !== undefined && { external_listing_id: dto.externalListingId }),
      ...(dto.externalRoomId !== undefined && { external_room_id: dto.externalRoomId }),
      ...(dto.rateOverride !== undefined && { rate_override: dto.rateOverride }),
      ...(dto.syncAvailability !== undefined && { sync_availability: dto.syncAvailability }),
      ...(dto.syncRates !== undefined && { sync_rates: dto.syncRates }),
      ...(dto.isActive !== undefined && { is_active: dto.isActive }),
    });

    return this.mappingsRepo.save(mapping);
  }

  async removeMapping(
    mappingId: string,
    channelId: string,
    propertyId: string,
  ): Promise<void> {
    const mapping = await this.mappingsRepo.findOne({
      where: { id: mappingId, channel_id: channelId },
      relations: ['channel'],
    });
    if (!mapping || mapping.channel?.property_id !== propertyId) {
      throw new NotFoundException('Mapping not found');
    }
    await this.mappingsRepo.remove(mapping);
  }

  // --- iCal Export (outbound feed) ------------------------------------------

  async generateICalExport(
    channelId: string,
    roomTypeId: string,
  ): Promise<string> {
    const channel = await this.channelsRepo.findOne({
      where: { id: channelId },
      relations: ['property'],
    });
    if (!channel) throw new NotFoundException('Channel not found');

    const roomType = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId },
    });
    // Tenant isolation: the room type must belong to the channel's property.
    if (!roomType || roomType.property_id !== channel.property_id) {
      throw new NotFoundException('Room type not found');
    }

    // Don't echo bookings that came from this very channel back to it.
    const echoSource = CHANNEL_TO_SOURCE[channel.type];

    const bookingsQb = this.bookingsRepo
      .createQueryBuilder('b')
      .innerJoin('b.room', 'r')
      .where('r.room_type_id = :roomTypeId', { roomTypeId })
      .andWhere('b.property_id = :propertyId', { propertyId: channel.property_id })
      .andWhere('b.status IN (:...statuses)', {
        statuses: [
          BookingStatus.CONFIRMED,
          BookingStatus.CHECKED_IN,
          BookingStatus.PENDING,
        ],
      })
      .andWhere('b.check_out >= CURRENT_DATE');
    if (echoSource && echoSource !== BookingSource.MANUAL) {
      bookingsQb.andWhere('b.source != :echoSource', { echoSource });
    }
    const bookings = await bookingsQb.getMany();

    const blocked = await this.availabilityRepo
      .createQueryBuilder('a')
      .innerJoin('a.room', 'r')
      .where('r.room_type_id = :roomTypeId', { roomTypeId })
      .andWhere('a.status IN (:...statuses)', {
        statuses: [AvailabilityStatus.BLOCKED, AvailabilityStatus.MAINTENANCE],
      })
      .andWhere('a.date >= CURRENT_DATE')
      .getMany();

    const events = [
      ...bookings.map((b) => ({
        uid: `booking-${b.id}@propertyos`,
        summary: `Reserved - ${b.reference_number}`,
        checkIn: b.check_in,
        checkOut: b.check_out,
      })),
      ...this.groupBlockedDates(blocked),
    ];

    return this.icalService.generateICalFeed(
      channel.property?.name || 'Property',
      roomType.name,
      events,
    );
  }

  async getICalExportByToken(
    token: string,
    roomTypeId: string,
  ): Promise<string> {
    const channel = await this.channelsRepo.findOne({
      where: { ical_export_token: token },
    });
    if (!channel) throw new NotFoundException('Invalid export token');
    return this.generateICalExport(channel.id, roomTypeId);
  }

  private groupBlockedDates(
    rows: RoomAvailability[],
  ): { uid: string; summary: string; checkIn: string; checkOut: string }[] {
    if (rows.length === 0) return [];

    const sorted = rows.sort(
      (a, b) =>
        `${a.room_id}-${a.date}`.localeCompare(`${b.room_id}-${b.date}`),
    );

    const groups: { uid: string; summary: string; checkIn: string; checkOut: string }[] = [];
    let current = sorted[0]!;
    let startDate = current.date;
    let endDate = current.date;
    let roomId = current.room_id;

    for (let i = 1; i < sorted.length; i++) {
      const row = sorted[i]!;
      const nextDay = new Date(endDate);
      nextDay.setDate(nextDay.getDate() + 1);
      const nextDateStr = nextDay.toISOString().split('T')[0]!;

      if (row.room_id === roomId && row.date === nextDateStr) {
        endDate = row.date;
      } else {
        const endPlusOne = new Date(endDate);
        endPlusOne.setDate(endPlusOne.getDate() + 1);
        groups.push({
          uid: `blocked-${roomId}-${startDate}@propertyos`,
          summary: 'Not Available',
          checkIn: startDate,
          checkOut: endPlusOne.toISOString().split('T')[0]!,
        });
        startDate = row.date;
        endDate = row.date;
        roomId = row.room_id;
      }
    }

    const endPlusOne = new Date(endDate);
    endPlusOne.setDate(endPlusOne.getDate() + 1);
    groups.push({
      uid: `blocked-${roomId}-${startDate}@propertyos`,
      summary: 'Not Available',
      checkIn: startDate,
      checkOut: endPlusOne.toISOString().split('T')[0]!,
    });

    return groups;
  }

  // --- iCal Import (inbound sync) -------------------------------------------

  async syncICalImport(channelId: string, propertyId?: string): Promise<SyncLog> {
    const start = Date.now();
    const channel = await this.channelsRepo.findOne({
      where: { id: channelId, ...(propertyId ? { property_id: propertyId } : {}) },
      relations: ['mappings'],
    });
    if (!channel) throw new NotFoundException('Channel not found');
    if (!channel.ical_import_url) {
      throw new BadRequestException('No iCal import URL configured');
    }

    const log = this.syncLogsRepo.create({
      channel_id: channelId,
      direction: SyncDirection.IMPORT,
      status: SyncStatus.SUCCESS,
    });

    try {
      const response = await safeFetch(channel.ical_import_url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const icalText = await response.text();
      const events = this.icalService.parseICalFeed(icalText);

      let imported = 0;
      let conflicts = 0;
      let conflictsResolved = 0;

      const feedUids = new Set<string>();
      for (const event of events) {
        if (event.uid) feedUids.add(event.uid);
        const result = await this.processImportedEvent(channel, event);
        if (result === 'imported') imported++;
        if (result === 'conflict') conflicts++;
        if (result === 'resolved') {
          conflicts++;
          conflictsResolved++;
        }
      }
      // B19: release future bookings whose UID vanished from the feed.
      // An empty feed is treated as a glitch, never as "everything cancelled".
      if (feedUids.size > 0) await this.releaseMissingFeedBookings(channel, feedUids);

      log.bookings_imported = imported;
      log.conflicts_found = conflicts;
      log.conflicts_resolved = conflictsResolved;

      channel.last_sync_at = new Date();
      channel.last_sync_error = null as any;
      if (channel.status === ChannelStatus.ERROR) {
        channel.status = ChannelStatus.ACTIVE;
      }
    } catch (err: any) {
      log.status = SyncStatus.FAILED;
      log.error_message = err.message;
      channel.last_sync_error = err.message;
      channel.status = ChannelStatus.ERROR;
      this.logger.error(`iCal sync failed for channel ${channelId}: ${err.message}`);
    }

    log.duration_ms = Date.now() - start;
    await this.channelsRepo.save(channel);
    return this.syncLogsRepo.save(log);
  }

  private async processImportedEvent(
    channel: Channel,
    event: ICalEvent,
  ): Promise<'imported' | 'skipped' | 'conflict' | 'resolved'> {
    const isCancelled = String(event.status || '').toUpperCase() === 'CANCELLED';

    const existingBooking = await this.bookingsRepo.findOne({
      where: { source_ref: event.uid, property_id: channel.property_id },
    });
    if (existingBooking) {
      // B19: the feed is the source of truth for bookings it created.
      if (isCancelled) {
        await this.releaseFeedBooking(existingBooking, 'Cancelled in iCal feed');
        return 'skipped';
      }
      if (
        existingBooking.check_in !== event.dtstart ||
        existingBooking.check_out !== event.dtend
      ) {
        return (await this.moveFeedBooking(existingBooking, event)) ? 'skipped' : 'conflict';
      }
      return 'skipped';
    }
    if (isCancelled) return 'skipped';
    if (await this.adoptImportedBooking(channel, event)) return 'skipped';

    const checkIn = event.dtstart;
    const checkOut = event.dtend;
    const source = CHANNEL_TO_SOURCE[channel.type];

    const picked = await this.pickMappingAndRoom(channel, event);
    if (picked === 'none') return 'skipped';
    if (picked === 'conflict') return 'conflict';
    const { mapping, room: availableRoom } = picked;

    const created = await runSerializable(this.dataSource, async (manager) => {
      const guest = await this.findOrCreateChannelGuest(
        manager,
        channel,
        event.summary,
      );

      const nights = this.calculateNights(checkIn, checkOut);
      const roomType = await manager.findOne(RoomType, {
        where: { id: mapping.room_type_id },
      });
      // Owner/OTA blocks ("Not available", "Blocked", ...) hold inventory but
      // are not revenue, so they are priced at zero.
      const isBlock = ChannelsService.BLOCK_SUMMARY.test(event.summary || '');
      const rate = isBlock ? 0 : Number(roomType?.base_price || 0);
      const refNum = await generateBookingReference(manager);

      const booking = manager.create(Booking, {
        property_id: channel.property_id,
        room_id: availableRoom.id,
        guest_id: guest.id,
        reference_number: refNum,
        check_in: checkIn,
        check_out: checkOut,
        nights,
        nightly_rate: rate,
        total_price: rate * nights,
        currency: 'ZAR',
        status: BookingStatus.CONFIRMED,
        source,
        source_ref: event.uid,
        guest_count: 1,
        special_requests: event.description || undefined,
      });
      await manager.save(Booking, booking);

      const dates = this.getDateRange(checkIn, checkOut);
      for (const date of dates) {
        await manager.upsert(
          RoomAvailability,
          {
            room_id: availableRoom.id,
            date,
            status: AvailabilityStatus.BOOKED,
            booking_id: booking.id,
          },
          { conflictPaths: { room_id: true, date: true } },
        );
      }

      return booking;
    });

    // B19: emit only after commit, with the shape BookingsService uses.
    this.eventEmitter.emit(
      BOOKING_EVENTS.CREATED,
      new BookingCreatedEvent(
        created.id, created.property_id, created.reference_number, created.source,
        created, created.room_id, created.guest_id, created.check_in, created.check_out,
      ),
    );
    return 'imported';
  }

  /**
   * B32 mapping rule for iCal events. Only active mappings are considered.
   * 1. A mapping whose external_listing_id / external_room_id appears in the
   *    event UID, summary or description wins.
   * 2. Otherwise each active mapping is tried in creation order and the first
   *    room type with a free room for the dates is used (a feed with a single
   *    mapping therefore behaves as before).
   */
  private async pickMappingAndRoom(
    channel: Channel,
    event: ICalEvent,
  ): Promise<{ mapping: ChannelMapping; room: Room } | 'none' | 'conflict'> {
    const active = (channel.mappings || []).filter((m) => m.is_active !== false);
    if (active.length === 0) return 'none';
    const haystack = `${event.uid} ${event.summary || ''} ${event.description || ''}`;
    const matched = active.find((m) =>
      [m.external_listing_id, m.external_room_id].some((ext) => !!ext && haystack.includes(ext)),
    );
    const candidates = matched ? [matched] : active;

    let anyRooms = false;
    for (const mapping of candidates) {
      const rooms = await this.roomsRepo.find({
        where: { room_type_id: mapping.room_type_id, is_active: true },
      });
      if (rooms.length === 0) continue;
      anyRooms = true;
      const room = await this.findAvailableRoom(rooms, event.dtstart, event.dtend);
      if (room) return { mapping, room };
    }
    return anyRooms ? 'conflict' : 'none';
  }

  /** B19: cancel a feed-imported booking and free its nights. */
  private async releaseFeedBooking(booking: Booking, reason: string): Promise<boolean> {
    if (![BookingStatus.CONFIRMED, BookingStatus.PENDING].includes(booking.status)) return false;
    await this.dataSource.transaction(async (manager) => {
      booking.status = BookingStatus.CANCELLED;
      booking.cancelled_at = new Date();
      booking.cancellation_reason = reason;
      await manager.save(Booking, booking);
      await manager.query(
        `UPDATE room_availability
         SET status = 'available', booking_id = NULL, updated_at = NOW()
         WHERE booking_id = $1`,
        [booking.id],
      );
    });
    this.eventEmitter.emit(
      BOOKING_EVENTS.CANCELLED,
      new BookingCancelledEvent(booking.id, reason, booking.property_id),
    );
    return true;
  }

  /** B19: the feed moved an event's dates; move the booking (same room preferred). */
  private async moveFeedBooking(booking: Booking, event: ICalEvent): Promise<boolean> {
    if (![BookingStatus.CONFIRMED, BookingStatus.PENDING].includes(booking.status)) return true;
    const current = await this.roomsRepo.findOne({ where: { id: booking.room_id } });
    const siblings = current
      ? await this.roomsRepo.find({ where: { room_type_id: current.room_type_id, is_active: true } })
      : [];
    const ordered = current ? [current, ...siblings.filter((r) => r.id !== current.id)] : siblings;
    const room = await this.findAvailableRoom(ordered, event.dtstart, event.dtend, booking.id);
    if (!room) return false;

    const nights = this.calculateNights(event.dtstart, event.dtend);
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE room_availability
         SET status = 'available', booking_id = NULL, updated_at = NOW()
         WHERE booking_id = $1`,
        [booking.id],
      );
      booking.check_in = event.dtstart;
      booking.check_out = event.dtend;
      booking.room_id = room.id;
      booking.nights = nights;
      booking.total_price = Number(booking.nightly_rate || 0) * nights;
      await manager.save(Booking, booking);
      for (const date of this.getDateRange(event.dtstart, event.dtend)) {
        await manager.upsert(
          RoomAvailability,
          { room_id: room.id, date, status: AvailabilityStatus.BOOKED, booking_id: booking.id },
          { conflictPaths: { room_id: true, date: true } },
        );
      }
    });
    return true;
  }

  /**
   * A stay the owner brought in from a file also appears in the calendar feed.
   * Links the two, so the feed doesn't book the same guest a second room.
   */
  private async adoptImportedBooking(channel: Channel, event: ICalEvent): Promise<boolean> {
    const roomTypeIds = (channel.mappings || []).filter((m) => m.is_active).map((m) => m.room_type_id);
    if (!roomTypeIds.length) return false;
    const booking = await this.bookingsRepo.findOne({
      where: {
        property_id: channel.property_id,
        source: CHANNEL_TO_SOURCE[channel.type],
        source_ref: Like('import:%'),
        check_in: event.dtstart,
        check_out: event.dtend,
        status: In([BookingStatus.CONFIRMED, BookingStatus.PENDING, BookingStatus.CHECKED_IN]),
        room: { room_type_id: In(roomTypeIds) },
      },
      order: { reference_number: 'ASC' },
    });
    if (!booking) return false;
    await this.bookingsRepo.update(booking.id, { source_ref: event.uid });
    return true;
  }

  /**
   * B19: future, still-active bookings this feed created (same source, a UID
   * in source_ref, not a Channex booking) whose UID no longer appears.
   */
  private async releaseMissingFeedBookings(channel: Channel, feedUids: Set<string>): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);
    const candidates = await this.bookingsRepo
      .createQueryBuilder('b')
      .where('b.property_id = :pid', { pid: channel.property_id })
      .andWhere('b.source = :source', { source: CHANNEL_TO_SOURCE[channel.type] })
      .andWhere('b.source_ref IS NOT NULL')
      .andWhere("b.source_ref NOT LIKE 'import:%'")
      .andWhere('b.status IN (:...statuses)', {
        statuses: [BookingStatus.CONFIRMED, BookingStatus.PENDING],
      })
      .andWhere('b.check_out >= :today', { today })
      .andWhere('NOT EXISTS (SELECT 1 FROM channex_revisions r WHERE r.booking_id = b.id)')
      .getMany();
    let released = 0;
    for (const b of candidates) {
      if (feedUids.has(b.source_ref)) continue;
      if (await this.releaseFeedBooking(b, 'Removed from iCal feed')) released++;
    }
    return released;
  }

  private async findAvailableRoom(
    rooms: Room[],
    checkIn: string,
    checkOut: string,
    excludeBookingId?: string,
  ): Promise<Room | null> {
    const dates = this.getDateRange(checkIn, checkOut);

    for (const room of rooms) {
      const qb = this.availabilityRepo
        .createQueryBuilder('a')
        .where('a.room_id = :roomId', { roomId: room.id })
        .andWhere('a.date IN (:...dates)', { dates })
        .andWhere('a.status != :available', {
          available: AvailabilityStatus.AVAILABLE,
        });
      if (excludeBookingId) {
        qb.andWhere('(a.booking_id IS NULL OR a.booking_id != :bid)', { bid: excludeBookingId });
      }
      const conflicts = await qb.getCount();

      if (conflicts === 0) return room;
    }

    return null;
  }

  private async findOrCreateChannelGuest(
    manager: any,
    channel: Channel,
    summary: string,
  ): Promise<Guest> {
    const channelName = channel.name;
    const email = `${channel.type}-import@propertyos.local`;

    let guest = await manager.findOne(Guest, {
      where: { email, property_id: channel.property_id },
    });

    if (!guest) {
      guest = manager.create(Guest, {
        property_id: channel.property_id,
        first_name: channelName,
        last_name: 'Guest',
        email,
      });
      guest = await manager.save(Guest, guest);
    }

    return guest;
  }

  private calculateNights(checkIn: string, checkOut: string): number {
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    return Math.max(1, Math.round((d2.getTime() - d1.getTime()) / 86400000));
  }

  private getDateRange(checkIn: string, checkOut: string): string[] {
    const dates: string[] = [];
    const start = new Date(checkIn);
    const end = new Date(checkOut);
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      dates.push(d.toISOString().split('T')[0]!);
    }
    return dates;
  }

  // --- Sync Logs ------------------------------------------------------------

  async getSyncLogs(
    channelId: string,
    propertyId: string,
    limit = 20,
  ): Promise<SyncLog[]> {
    await this.getChannel(channelId, propertyId);
    return this.syncLogsRepo.find({
      where: { channel_id: channelId },
      order: { created_at: 'DESC' },
      take: limit,
    });
  }

  // --- Revenue by source report ---------------------------------------------

  async getRevenueByChannel(
    propertyId: string,
    from?: string,
    to?: string,
  ): Promise<any[]> {
    if (!to) to = new Date().toISOString().slice(0, 10);
    if (!from) from = `${to.slice(0, 4)}-01-01`;
    return this.bookingsRepo
      .createQueryBuilder('b')
      .select('b.source', 'source')
      .addSelect('COUNT(b.id)', 'bookings')
      .addSelect('SUM(b.total_price)', 'revenue')
      .addSelect('AVG(b.nightly_rate)', 'avgRate')
      .where('b.property_id = :propertyId', { propertyId })
      .andWhere('b.check_in >= :from', { from })
      .andWhere('b.check_in <= :to', { to })
      .andWhere('b.status NOT IN (:...excluded)', {
        excluded: [BookingStatus.CANCELLED],
      })
      // iCal blocks are stored at zero and must not count as bookings/revenue.
      .andWhere('b.total_price > 0')
      .groupBy('b.source')
      .orderBy('revenue', 'DESC')
      .getRawMany();
  }

  // --- Rate parity -----------------------------------------------------------

  /**
   * B32: parity is measured against the priced direct rate for `date`
   * (default today, one-night stay) from the pricing engine — seasonal/DOW/
   * occupancy rules and calendar price overrides included — not base_price.
   */
  async getRateParity(propertyId: string, date?: string) {
    const night = date || new Date().toISOString().slice(0, 10);
    const channels = await this.channelsRepo.find({
      where: { property_id: propertyId },
      relations: ['mappings', 'mappings.room_type'],
    });

    const roomTypes = await this.roomTypesRepo.find({
      where: { property_id: propertyId },
    });

    const parity: Array<{
      roomType: { id: string; name: string; basePrice: number; pricedRate: number; date: string };
      channels: Array<{
        channelId: string;
        channelName: string;
        channelType: string;
        effectiveRate: number;
        rateMarkupPercent: number;
        rateOverride: number | null;
        deviationPercent: number;
        status: 'match' | 'higher' | 'lower';
      }>;
    }> = [];

    for (const rt of roomTypes) {
      const basePrice = Number(rt.base_price);
      let pricedRate = basePrice;
      if (this.pricingService) {
        try {
          const quote = await this.pricingService.calculatePrice(propertyId, rt.id, basePrice, night, 0, 1, 0);
          pricedRate = quote.price;
        } catch {
          /* fall back to base price */
        }
      }
      const channelRates: typeof parity[number]['channels'] = [];

      for (const channel of channels) {
        const mapping = channel.mappings?.find(
          (m) => m.room_type_id === rt.id && m.is_active,
        );
        if (!mapping) continue;

        const rateOverride = mapping.rate_override
          ? Number(mapping.rate_override)
          : null;
        const markupPercent = Number(channel.rate_markup_percent || 0);
        const effectiveRate = rateOverride ?? Math.round(pricedRate * (1 + markupPercent / 100) * 100) / 100;
        const deviationPercent = pricedRate > 0
          ? Math.round(((effectiveRate - pricedRate) / pricedRate) * 10000) / 100
          : 0;

        let status: 'match' | 'higher' | 'lower' = 'match';
        if (deviationPercent > 1) status = 'higher';
        else if (deviationPercent < -1) status = 'lower';

        channelRates.push({
          channelId: channel.id,
          channelName: channel.name,
          channelType: channel.type,
          effectiveRate,
          rateMarkupPercent: markupPercent,
          rateOverride,
          deviationPercent,
          status,
        });
      }

      parity.push({
        roomType: { id: rt.id, name: rt.name, basePrice, pricedRate, date: night },
        channels: channelRates,
      });
    }

    return parity;
  }

  // --- Connection test -------------------------------------------------------

  async testConnection(
    channelId: string,
    propertyId: string,
  ): Promise<{ connected: boolean; message: string }> {
    const channel = await this.getChannel(channelId, propertyId);

    if (channel.ical_import_url) {
      try {
        const res = await safeFetch(channel.ical_import_url, { method: 'HEAD' });
        if (res.ok) {
          return { connected: true, message: 'iCal feed is reachable' };
        }
        return { connected: false, message: `HTTP ${res.status}: ${res.statusText}` };
      } catch (err: any) {
        return { connected: false, message: err.message };
      }
    }

    if (Object.keys(channel.credentials).length > 0) {
      return { connected: true, message: 'API credentials configured (pending activation)' };
    }

    return { connected: false, message: 'No import URL or API credentials configured' };
  }
}
