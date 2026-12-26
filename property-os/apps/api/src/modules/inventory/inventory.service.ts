import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { RoomType } from './entities/room-type.entity';
import { RoomAmenity } from './entities/room-amenity.entity';
import { Room } from './entities/room.entity';
import {
  AvailabilityStatus,
  RoomAvailability,
} from './entities/room-availability.entity';
import {
  CreateRoomTypeDto,
  UpdateRoomTypeDto,
} from './dto/room-type.dto';
import { CreateRoomDto, UpdateRoomDto } from './dto/room.dto';
import {
  AvailabilityQueryDto,
  BlockDatesDto,
  BulkAvailabilityUpdateDto,
  UnblockDatesDto,
} from './dto/availability.dto';
import { RatePeriod } from './entities/rate-period.entity';
import { CreateRatePeriodDto, UpdateRatePeriodDto } from './dto/rate-period.dto';

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
    @InjectRepository(RoomAmenity)
    private amenitiesRepo: Repository<RoomAmenity>,
    @InjectRepository(Room)
    private roomsRepo: Repository<Room>,
    @InjectRepository(RoomAvailability)
    private availabilityRepo: Repository<RoomAvailability>,
    @InjectRepository(RatePeriod)
    private ratePeriodRepo: Repository<RatePeriod>,
    private dataSource: DataSource,
  ) {}

  // -- Room Types -----------------------------------------------------------

  createRoomType(propertyId: string, dto: CreateRoomTypeDto): Promise<RoomType> {
    return this.dataSource.transaction(async (manager) => {
      const { amenities, ...rest } = dto;
      const roomType = manager.create(RoomType, {
        ...rest,
        property_id: propertyId,
      });
      const saved = await manager.save(roomType);

      if (amenities?.length) {
        const rows = amenities.map((a) =>
          manager.create(RoomAmenity, {
            room_type_id: saved.id,
            amenity: a.amenity,
            icon: a.icon,
          }),
        );
        await manager.save(rows);
      }

      return (await manager.findOne(RoomType, {
        where: { id: saved.id },
        relations: ['amenities', 'rooms'],
      }))!;
    });
  }

  listRoomTypes(propertyId: string): Promise<RoomType[]> {
    return this.roomTypesRepo.find({
      where: { property_id: propertyId },
      relations: ['amenities', 'rooms'],
      order: { sort_order: 'ASC', created_at: 'ASC' },
    });
  }

  async updateRoomType(
    roomTypeId: string,
    propertyId: string,
    dto: UpdateRoomTypeDto,
  ): Promise<RoomType> {
    return this.dataSource.transaction(async (manager) => {
      const rt = await manager.findOne(RoomType, {
        where: { id: roomTypeId, property_id: propertyId },
      });
      if (!rt) throw new NotFoundException('Room type not found');

      const { amenities, ...rest } = dto;
      Object.assign(rt, rest);
      await manager.save(rt);

      if (amenities) {
        await manager.delete(RoomAmenity, { room_type_id: rt.id });
        if (amenities.length) {
          const rows = amenities.map((a) =>
            manager.create(RoomAmenity, {
              room_type_id: rt.id,
              amenity: a.amenity,
              icon: a.icon,
            }),
          );
          await manager.save(rows);
        }
      }

      return (await manager.findOne(RoomType, {
        where: { id: rt.id },
        relations: ['amenities', 'rooms'],
      }))!;
    });
  }

  // -- Rooms ---------------------------------------------------------------

  createRoom(propertyId: string, dto: CreateRoomDto): Promise<Room> {
    return this.dataSource.transaction(async (manager) => {
      const rt = await manager.findOne(RoomType, {
        where: { id: dto.room_type_id, property_id: propertyId },
      });
      if (!rt) {
        throw new BadRequestException(
          'Room type does not belong to this property',
        );
      }

      const room = manager.create(Room, {
        property_id: propertyId,
        room_type_id: dto.room_type_id,
        name: dto.name,
        floor: dto.floor,
        notes: dto.notes,
        is_active: dto.is_active ?? true,
        sort_order: dto.sort_order ?? 0,
      });
      const saved = await manager.save(room);

      // Auto-populate 365 days of availability via generate_series
      await manager.query(
        `INSERT INTO room_availability (room_id, date, status)
         SELECT $1::uuid, d::date, 'available'
         FROM generate_series(
           CURRENT_DATE,
           CURRENT_DATE + INTERVAL '365 days',
           INTERVAL '1 day'
         ) AS d
         ON CONFLICT (room_id, date) DO NOTHING`,
        [saved.id],
      );

      return saved;
    });
  }

  listRooms(propertyId: string): Promise<Room[]> {
    return this.roomsRepo.find({
      where: { property_id: propertyId },
      relations: ['room_type'],
      order: { sort_order: 'ASC', name: 'ASC' },
    });
  }

  async updateRoom(
    roomId: string,
    propertyId: string,
    dto: UpdateRoomDto,
  ): Promise<Room> {
    const room = await this.roomsRepo.findOne({
      where: { id: roomId, property_id: propertyId },
    });
    if (!room) throw new NotFoundException('Room not found');
    // Moving a room to another type must stay inside this property (audit N3).
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    Object.assign(room, dto);
    return this.roomsRepo.save(room);
  }

  // -- Soft deletes (C9) -----------------------------------------------------

  /** Booking statuses that still hold inventory. */
  private static readonly LIVE_BOOKING_STATUSES = ['pending', 'confirmed', 'checked_in'];

  /** Number of live bookings that have not yet checked out for the given rooms. */
  private async countFutureLiveBookings(propertyId: string, roomIds: string[]): Promise<number> {
    if (!roomIds.length) return 0;
    const rows = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM bookings
       WHERE property_id = $1 AND room_id = ANY($2::uuid[])
         AND status = ANY($3::text[]) AND check_out > CURRENT_DATE`,
      [propertyId, roomIds, InventoryService.LIVE_BOOKING_STATUSES],
    );
    return Number(rows?.[0]?.n ?? 0);
  }

  /**
   * Soft-deletes a room type (is_active=false) and deactivates its rooms.
   * Refused with 409 while any of its rooms has a live future booking.
   */
  async deleteRoomType(roomTypeId: string, propertyId: string): Promise<RoomType> {
    const rt = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId },
    });
    if (!rt) throw new NotFoundException('Room type not found');
    const rooms = await this.roomsRepo.find({
      where: { room_type_id: roomTypeId, property_id: propertyId },
      select: ['id'],
    });
    const live = await this.countFutureLiveBookings(propertyId, rooms.map((r) => r.id));
    if (live > 0) {
      throw new ConflictException(
        `This room type has ${live} upcoming booking(s). Move or cancel them before deleting it.`,
      );
    }
    if (rooms.length) {
      await this.roomsRepo.update(
        { room_type_id: roomTypeId, property_id: propertyId },
        { is_active: false },
      );
    }
    rt.is_active = false;
    return this.roomTypesRepo.save(rt);
  }

  /** Soft-deletes a room (is_active=false); 409 while it has a live future booking. */
  async deleteRoom(roomId: string, propertyId: string): Promise<Room> {
    const room = await this.roomsRepo.findOne({
      where: { id: roomId, property_id: propertyId },
    });
    if (!room) throw new NotFoundException('Room not found');
    const live = await this.countFutureLiveBookings(propertyId, [room.id]);
    if (live > 0) {
      throw new ConflictException(
        `This room has ${live} upcoming booking(s). Move or cancel them before deleting it.`,
      );
    }
    room.is_active = false;
    return this.roomsRepo.save(room);
  }

  // -- Availability --------------------------------------------------------

  async getAvailability(propertyId: string, q: AvailabilityQueryDto) {
    if (q.endDate < q.startDate) {
      throw new BadRequestException('endDate must be >= startDate');
    }

    const roomsQb = this.roomsRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.room_type', 'rt')
      .where('r.property_id = :propertyId', { propertyId })
      .andWhere('r.is_active = true');

    if (q.roomTypeId) {
      roomsQb.andWhere('r.room_type_id = :rtId', { rtId: q.roomTypeId });
    }

    const rooms = await roomsQb.getMany();
    if (!rooms.length) return { rooms: [], days: [] };

    const roomIds = rooms.map((r) => r.id);
    const days = await this.availabilityRepo.find({
      where: {
        room_id: In(roomIds),
        date: this.dateBetween(q.startDate, q.endDate),
      },
      order: { date: 'ASC' },
    });

    // Group by room → [{date,status,price}]
    const byRoom = new Map<string, any[]>();
    for (const r of rooms) byRoom.set(r.id, []);
    for (const a of days) {
      byRoom.get(a.room_id)?.push({
        date: a.date,
        status: a.status,
        price:
          a.price_override !== null && a.price_override !== undefined
            ? Number(a.price_override)
            : Number(rooms.find((r) => r.id === a.room_id)?.room_type?.base_price ?? 0),
        booking_id: a.booking_id,
      });
    }

    return {
      rooms: rooms.map((r) => ({
        id: r.id,
        name: r.name,
        room_type: r.room_type
          ? { id: r.room_type.id, name: r.room_type.name }
          : null,
        days: byRoom.get(r.id) ?? [],
      })),
    };
  }

  async blockDates(propertyId: string, dto: BlockDatesDto) {
    await this.assertRoomBelongs(dto.room_id, propertyId);
    if (dto.end_date < dto.start_date) {
      throw new BadRequestException('end_date must be >= start_date');
    }
    const result = await this.availabilityRepo
      .createQueryBuilder()
      .update(RoomAvailability)
      .set({
        status: AvailabilityStatus.BLOCKED,
        blocked_reason: dto.reason ?? null,
      })
      .where('room_id = :roomId', { roomId: dto.room_id })
      .andWhere('date BETWEEN :start AND :end', {
        start: dto.start_date,
        end: dto.end_date,
      })
      .andWhere('status = :avail', { avail: AvailabilityStatus.AVAILABLE })
      .execute();
    return { blocked: result.affected ?? 0 };
  }

  async unblockDates(propertyId: string, dto: UnblockDatesDto) {
    await this.assertRoomBelongs(dto.room_id, propertyId);
    const result = await this.availabilityRepo
      .createQueryBuilder()
      .update(RoomAvailability)
      .set({
        status: AvailabilityStatus.AVAILABLE,
        blocked_reason: null,
      })
      .where('room_id = :roomId', { roomId: dto.room_id })
      .andWhere('date BETWEEN :start AND :end', {
        start: dto.start_date,
        end: dto.end_date,
      })
      .andWhere('status = :blocked', { blocked: AvailabilityStatus.BLOCKED })
      .execute();
    return { unblocked: result.affected ?? 0 };
  }

  // -- Bulk Availability Update ------------------------------------------------

  async bulkUpdateAvailability(propertyId: string, dto: BulkAvailabilityUpdateDto) {
    if (dto.end_date < dto.start_date) {
      throw new BadRequestException('end_date must be >= start_date');
    }

    for (const roomId of dto.room_ids) {
      await this.assertRoomBelongs(roomId, propertyId);
    }

    const setClause: Record<string, any> = { status: dto.status };
    if (dto.price_override !== undefined) {
      setClause.price_override = dto.price_override;
    }
    if (dto.status === AvailabilityStatus.BLOCKED && dto.reason) {
      setClause.blocked_reason = dto.reason;
    }
    if (dto.status === AvailabilityStatus.AVAILABLE) {
      setClause.blocked_reason = null;
      setClause.booking_id = null;
    }

    const qb = this.availabilityRepo
      .createQueryBuilder()
      .update(RoomAvailability)
      .set(setClause)
      .where('room_id IN (:...roomIds)', { roomIds: dto.room_ids })
      .andWhere('date BETWEEN :start AND :end', {
        start: dto.start_date,
        end: dto.end_date,
      });

    if (dto.status === AvailabilityStatus.BLOCKED || dto.status === AvailabilityStatus.MAINTENANCE) {
      qb.andWhere('status = :available', { available: AvailabilityStatus.AVAILABLE });
    }

    // Never free a night that a live booking still holds (B12). Those rows are
    // left untouched and reported back so the UI can say why.
    let skipped: { room_id: string; date: string; booking_id: string }[] = [];
    if (dto.status === AvailabilityStatus.AVAILABLE) {
      // Checked-out stays keep their nights too, so history and reports stay intact.
      const liveStatuses = [...InventoryService.LIVE_BOOKING_STATUSES, 'checked_out'];
      skipped = await this.availabilityRepo
        .createQueryBuilder('ra')
        .select('ra.room_id', 'room_id')
        .addSelect('ra.date', 'date')
        .addSelect('ra.booking_id', 'booking_id')
        .innerJoin('bookings', 'b', 'b.id = ra.booking_id')
        .where('ra.room_id IN (:...roomIds)', { roomIds: dto.room_ids })
        .andWhere('ra.date BETWEEN :start AND :end', {
          start: dto.start_date,
          end: dto.end_date,
        })
        .andWhere('b.status IN (:...liveStatuses)', { liveStatuses })
        .orderBy('ra.date', 'ASC')
        .getRawMany();
      qb.andWhere(
        `(booking_id IS NULL OR booking_id NOT IN (SELECT id FROM bookings WHERE status IN (:...liveStatuses)))`,
        { liveStatuses },
      );
    }

    const result = await qb.execute();
    return { updated: result.affected ?? 0, skipped_count: skipped.length, skipped };
  }

  // -- Rate Periods -----------------------------------------------------------

  async createRatePeriod(propertyId: string, dto: CreateRatePeriodDto): Promise<RatePeriod> {
    if (dto.end_date < dto.start_date) {
      throw new BadRequestException('end_date must be >= start_date');
    }
    this.assertRatePeriodHasEffect(dto);
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    await this.assertNoPricingOverlap(propertyId, dto);
    const rp = this.ratePeriodRepo.create({
      ...dto,
      property_id: propertyId,
    });
    return this.ratePeriodRepo.save(rp);
  }

  /** A rate period must change the price or set at least one restriction. */
  private assertRatePeriodHasEffect(p: {
    price_override?: number | null;
    price_modifier?: number | null;
    min_stay?: number | null;
    max_stay?: number | null;
    closed_to_arrival?: boolean | null;
    closed_to_departure?: boolean | null;
    stop_sell?: boolean | null;
  }) {
    const has =
      p.price_override != null ||
      p.price_modifier != null ||
      p.min_stay != null ||
      p.max_stay != null ||
      !!p.closed_to_arrival ||
      !!p.closed_to_departure ||
      !!p.stop_sell;
    if (!has) {
      throw new BadRequestException(
        'A rate period needs a price (override or % adjustment) or at least one restriction',
      );
    }
    if (p.min_stay != null && p.max_stay != null && p.min_stay > p.max_stay) {
      throw new BadRequestException('min_stay cannot be greater than max_stay');
    }
  }

  /** The room type must belong to the property: stops cross-tenant references. */
  async assertRoomTypeInProperty(propertyId: string, roomTypeId?: string | null) {
    if (!roomTypeId) return;
    const rt = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId },
    });
    if (!rt) throw new BadRequestException('Room type does not belong to this property');
  }

  /**
   * Two active price-setting periods for the same scope (same room type, or
   * both property-wide) must not overlap, otherwise the winner is ambiguous.
   * Restriction-only periods may overlap freely.
   */
  private async assertNoPricingOverlap(
    propertyId: string,
    p: {
      start_date: string;
      end_date: string;
      room_type_id?: string | null;
      price_override?: number | null;
      price_modifier?: number | null;
      is_active?: boolean;
    },
    excludeId?: string,
  ) {
    if (p.is_active === false) return;
    if (p.price_override == null && p.price_modifier == null) return;
    const qb = this.ratePeriodRepo
      .createQueryBuilder('rp')
      .where('rp.property_id = :propertyId', { propertyId })
      .andWhere('rp.is_active = true')
      .andWhere('(rp.price_override IS NOT NULL OR rp.price_modifier IS NOT NULL)')
      .andWhere('rp.start_date <= :end AND rp.end_date >= :start', {
        start: p.start_date,
        end: p.end_date,
      });
    if (p.room_type_id) {
      qb.andWhere('rp.room_type_id = :rt', { rt: p.room_type_id });
    } else {
      qb.andWhere('rp.room_type_id IS NULL');
    }
    if (excludeId) qb.andWhere('rp.id != :excludeId', { excludeId });
    const clash = await qb.getOne();
    if (clash) {
      throw new ConflictException(
        `Overlaps the pricing period "${clash.name}" (${clash.start_date} to ${clash.end_date}). Adjust the dates or deactivate it first.`,
      );
    }
  }

  async listRatePeriods(propertyId: string): Promise<RatePeriod[]> {
    return this.ratePeriodRepo.find({
      where: { property_id: propertyId },
      relations: ['room_type'],
      order: { start_date: 'ASC' },
    });
  }

  async updateRatePeriod(
    ratePeriodId: string,
    propertyId: string,
    dto: UpdateRatePeriodDto,
  ): Promise<RatePeriod> {
    const rp = await this.ratePeriodRepo.findOne({
      where: { id: ratePeriodId, property_id: propertyId },
    });
    if (!rp) throw new NotFoundException('Rate period not found');
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    Object.assign(rp, dto);
    if (rp.end_date < rp.start_date) {
      throw new BadRequestException('end_date must be >= start_date');
    }
    this.assertRatePeriodHasEffect(rp);
    await this.assertNoPricingOverlap(propertyId, rp, rp.id);
    return this.ratePeriodRepo.save(rp);
  }

  async deleteRatePeriod(ratePeriodId: string, propertyId: string): Promise<void> {
    const rp = await this.ratePeriodRepo.findOne({
      where: { id: ratePeriodId, property_id: propertyId },
    });
    if (!rp) throw new NotFoundException('Rate period not found');
    await this.ratePeriodRepo.remove(rp);
  }

  async getYieldRestrictions(
    roomTypeId: string,
    propertyId: string,
    checkIn: string,
    checkOut: string,
  ): Promise<{
    minStay: number | null;
    maxStay: number | null;
    closedToArrival: boolean;
    closedToDeparture: boolean;
    stopSell: boolean;
  }> {
    // Arrival-based rules (min/max stay, CTA) read the period containing the
    // check-in date; stop-sell covers every night of the stay; CTD is read from
    // the departure date only.
    const periods = await this.ratePeriodRepo
      .createQueryBuilder('rp')
      .where('rp.property_id = :propertyId', { propertyId })
      .andWhere('rp.is_active = true')
      .andWhere('rp.start_date <= :checkIn AND rp.end_date >= :checkIn', { checkIn })
      .andWhere('(rp.room_type_id = :roomTypeId OR rp.room_type_id IS NULL)', { roomTypeId })
      .orderBy('rp.room_type_id', 'DESC', 'NULLS LAST')
      .getMany();

    // Last sold night is the day before check-out (or the check-in night itself
    // when callers probe a single night with checkIn === checkOut).
    let lastNight = checkIn;
    if (checkOut > checkIn) {
      const d = new Date(`${checkOut}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      lastNight = d.toISOString().slice(0, 10);
    }
    const stopSellPeriods = await this.ratePeriodRepo
      .createQueryBuilder('rp')
      .where('rp.property_id = :propertyId', { propertyId })
      .andWhere('rp.is_active = true')
      .andWhere('rp.stop_sell = true')
      .andWhere('rp.start_date <= :lastNight AND rp.end_date >= :checkIn', { checkIn, lastNight })
      .andWhere('(rp.room_type_id = :roomTypeId OR rp.room_type_id IS NULL)', { roomTypeId })
      .getCount();

    let minStay: number | null = null;
    let maxStay: number | null = null;
    let closedToArrival = false;
    let closedToDeparture = false;
    let stopSell = false;

    for (const p of periods) {
      if (p.min_stay != null && (minStay == null || p.min_stay > minStay)) minStay = p.min_stay;
      if (p.max_stay != null && (maxStay == null || p.max_stay < maxStay)) maxStay = p.max_stay;
      if (p.closed_to_arrival) closedToArrival = true;
      if (p.stop_sell) stopSell = true;
    }
    if (stopSellPeriods > 0) stopSell = true;

    const checkOutPeriods = await this.ratePeriodRepo
      .createQueryBuilder('rp')
      .where('rp.property_id = :propertyId', { propertyId })
      .andWhere('rp.is_active = true')
      .andWhere('rp.start_date <= :checkOut AND rp.end_date >= :checkOut', { checkOut })
      .andWhere('(rp.room_type_id = :roomTypeId OR rp.room_type_id IS NULL)', { roomTypeId })
      .getMany();

    for (const p of checkOutPeriods) {
      if (p.closed_to_departure) closedToDeparture = true;
    }

    return { minStay, maxStay, closedToArrival, closedToDeparture, stopSell };
  }

  async getEffectivePrice(roomTypeId: string, propertyId: string, date: string): Promise<number> {
    const rt = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId },
    });
    if (!rt) throw new NotFoundException('Room type not found');

    const basePrice = Number(rt.base_price);

    const ratePeriod = await this.ratePeriodRepo
      .createQueryBuilder('rp')
      .where('rp.property_id = :propertyId', { propertyId })
      .andWhere('rp.is_active = true')
      .andWhere('rp.start_date <= :date AND rp.end_date >= :date', { date })
      .andWhere('(rp.room_type_id = :roomTypeId OR rp.room_type_id IS NULL)', { roomTypeId })
      // Restriction-only periods carry no price and must not mask a season.
      .andWhere('(rp.price_override IS NOT NULL OR rp.price_modifier IS NOT NULL)')
      // Prefer a specific room type over a wildcard; among equals the most
      // recently created period wins, so the result is deterministic.
      .orderBy('rp.room_type_id', 'DESC', 'NULLS LAST')
      .addOrderBy('rp.created_at', 'DESC')
      .addOrderBy('rp.id', 'ASC')
      .getOne();

    if (!ratePeriod) return basePrice;

    if (ratePeriod.price_override != null) {
      return Number(ratePeriod.price_override);
    }
    if (ratePeriod.price_modifier != null) {
      return Math.round(basePrice * (1 + Number(ratePeriod.price_modifier) / 100) * 100) / 100;
    }
    return basePrice;
  }

  async getDerivedPrice(
    roomTypeId: string,
    basePrice: number,
    guestCount: number,
  ): Promise<{ price: number; derivation: string | null }> {
    const rt = await this.roomTypesRepo.findOne({ where: { id: roomTypeId } });
    if (!rt) return { price: basePrice, derivation: null };

    const baseOccupancy = rt.base_occupancy || 2;

    if (guestCount === 1 && rt.single_occupancy_rate != null) {
      return { price: Number(rt.single_occupancy_rate), derivation: 'single_occupancy' };
    }

    if (guestCount > baseOccupancy && rt.extra_person_rate != null) {
      const extraGuests = guestCount - baseOccupancy;
      const surcharge = extraGuests * Number(rt.extra_person_rate);
      return {
        price: Math.round((basePrice + surcharge) * 100) / 100,
        derivation: 'extra_person',
      };
    }

    return { price: basePrice, derivation: null };
  }

  private async assertRoomBelongs(roomId: string, propertyId: string) {
    const room = await this.roomsRepo.findOne({
      where: { id: roomId, property_id: propertyId },
    });
    if (!room) {
      throw new BadRequestException('Room does not belong to this property');
    }
  }

  private dateBetween(start: string, end: string) {
    // Helper preserved for clarity; the queries that use it switched to QB.
    // TypeORM `Between` is imported here lazily to avoid type-name shadowing.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Between } = require('typeorm');
    return Between(start, end);
  }
}
