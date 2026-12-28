import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { LevyType } from '../tourism-levy/entities/tourism-levy-settings.entity';
import { generateBookingReference } from './booking-reference';
import { runSerializable } from '../../common/serializable';
import { AuditService } from '../audit/audit.service';
import { FolioItem, FolioCategory } from '../frontdesk/entities/folio-item.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager, In, Raw, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Booking, BookingSource, BookingStatus } from './entities/booking.entity';
import { Guest } from './entities/guest.entity';
import { RoomAvailability, AvailabilityStatus } from '../inventory/entities/room-availability.entity';
import { Room } from '../inventory/entities/room.entity';
import { RoomType } from '../inventory/entities/room-type.entity';
import { Property } from '../properties/entities/property.entity';
import { CreateBookingDto, GuestDto } from './dto/create-booking.dto';
import { PublicBookingDto, OnlineCheckInDto } from './dto/public-booking.dto';
import {
  CancelBookingDto,
  UpdateBookingDto,
  UpdateStatusDto,
} from './dto/update-booking.dto';
import {
  BOOKING_EVENTS,
  BookingCreatedEvent,
  BookingCancelledEvent,
  BookingModifiedEvent,
} from './events/booking.events';
import { PAYMENT_EVENTS, PaymentNoMethodEvent } from '../payments/events/payment.events';
import { PricingService } from '../pricing/pricing.service';
import { InventoryService } from '../inventory/inventory.service';
import { RatePlansService } from '../inventory/rate-plans.service';
import { PromosService } from '../promos/promos.service';
import { TourismLevyService } from '../tourism-levy/tourism-levy.service';
import { PaymentsService } from '../payments/payments.service';
import { PaymentType } from '../payments/entities/payment.entity';
import { RatePlan } from '../inventory/entities/rate-plan.entity';
import {
  ConsentStatus,
  ConsentType,
  GuestConsent,
  consentPurpose,
} from '../guests/entities/guest-consent.entity';
import { Package, PackagePricingType } from '../packages/entities/package.entity';
import { BookingPackage } from '../packages/entities/booking-package.entity';
import { holdExpiryOf } from './booking-holds';
import { toGuestBooking } from './guest-booking.view';
import { assertStayAllowed, getStayRestrictionViolations, loadStayRestrictions } from './booking-restrictions';

// OTA-sourced bookings were already confirmed by the channel; restrictions,
// backdating and occupancy rules are not re-applied to them.
const OTA_SOURCES = new Set<string>(['booking_com', 'airbnb', 'expedia']);

/** Terms already agreed with the guest. They stand even if rates or stay rules have changed since. */
export interface AgreedQuote {
  total: number;
  deposit: number;
}

export interface CreateBookingOpts {
  quote?: AgreedQuote;
  /** What a booking site already agreed with the guest, per room (same order as roomIds). */
  roomTotals?: number[];
  /** Run inside the booking transaction, before anything else and just before commit. */
  beforeCreate?: (manager: EntityManager) => Promise<void>;
  afterCreate?: (manager: EntityManager, booking: Booking) => Promise<void>;
  /** Runs after commit, before anyone is told about the booking. */
  beforeNotify?: (bookings: Booking[]) => Promise<void>;
  /** Unauthenticated widget booking: no backdating, never mutates existing guests. */
  isPublic?: boolean;
  property?: Property;
  requestId?: string;
  /** Per-room guest counts (same order as roomIds). */
  guestCounts?: number[];
  ratePlanId?: string;
  packages?: Array<{ packageId: string; quantity: number }>;
  promoCode?: string;
  status?: BookingStatus;
  /** Staff price override (caller must already hold payments:manage). */
  totalOverride?: number;
  overrideBy?: string;
}

interface PreparedRoom {
  roomId: string;
  guestCount: number;
  subtotal: number;
  discount: number;
  extras: number;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  [BookingStatus.PENDING]: [BookingStatus.CONFIRMED, BookingStatus.CANCELLED],
  [BookingStatus.CONFIRMED]: [
    BookingStatus.CHECKED_IN,
    BookingStatus.CANCELLED,
    BookingStatus.NO_SHOW,
  ],
  [BookingStatus.CHECKED_IN]: [BookingStatus.CHECKED_OUT],
};

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(Guest)
    private guestsRepo: Repository<Guest>,
    @InjectRepository(RoomAvailability)
    private availabilityRepo: Repository<RoomAvailability>,
    @InjectRepository(Room)
    private roomsRepo: Repository<Room>,
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    private dataSource: DataSource,
    private eventEmitter: EventEmitter2,
    private pricingService: PricingService,
    private inventoryService: InventoryService,
    private ratePlansService: RatePlansService,
    private promosService: PromosService,
    private tourismLevyService: TourismLevyService,
    @Inject(forwardRef(() => PaymentsService))
    private paymentsService: PaymentsService,
    @Optional()
    private auditService?: AuditService,
  ) {}

  // -- Resolve roomIds from DTO (backward compatible) -------------------------

  private resolveRoomIds(dto: CreateBookingDto): string[] {
    if (dto.roomIds?.length) return dto.roomIds;
    if (dto.roomId) return [dto.roomId];
    throw new BadRequestException('Either roomId or roomIds must be provided');
  }

  // -- Booking creation (staff + public, supports multi-room) -----------------
  //
  // Everything (availability, restrictions, pricing, promo, packages, guest,
  // booking rows) happens in ONE serializable transaction. Events are emitted
  // only after the transaction has committed so listeners can load the booking.
  //
  // Emitted payload (BookingCreatedEvent, one per booking row, post-commit):
  //   { bookingId, propertyId, referenceNumber, source,
  //     booking /* full committed Booking incl. guest/room/room_type */,
  //     roomId, guestId, checkIn, checkOut }

  async createBooking(
    dto: CreateBookingDto,
    opts: CreateBookingOpts = {},
  ): Promise<Booking | Booking[]> {
    const roomIds = this.resolveRoomIds(dto);
    if (new Set(roomIds).size !== roomIds.length) {
      throw new BadRequestException('The same room cannot be booked twice in one request');
    }
    const nights = this.calcNights(dto.checkIn, dto.checkOut);
    if (nights < 1) throw new BadRequestException('checkOut must be after checkIn');

    const source = (dto.source as BookingSource) ?? BookingSource.DIRECT;
    const isChannel = OTA_SOURCES.has(source);
    const isPublic = !!opts.isPublic;

    const property =
      opts.property ?? (await this.propertiesRepo.findOne({ where: { id: dto.propertyId } }));
    if (!property) throw new NotFoundException('Property not found');

    // Past check-in: never for public; staff only with explicit allowBackdate.
    // Channel (OTA) imports are exempt: the OTA already confirmed them.
    if (
      !isChannel &&
      !(dto.allowBackdate && !isPublic) &&
      dto.checkIn < this.todayLocal(property.timezone)
    ) {
      throw new BadRequestException('Check-in date cannot be in the past');
    }

    const isMultiRoom = roomIds.length > 1;
    const groupId = isMultiRoom ? randomUUID() : null;
    const nightDates = this.dateRange(dto.checkIn, dto.checkOut);

    const overrideAudit: Array<{ bookingId: string; referenceNumber: string; calculated: number; total: number }> = [];
    const created = await runSerializable(this.dataSource, async (manager) => {
      overrideAudit.length = 0; // transaction callback may be retried
      await opts.beforeCreate?.(manager);
      const guest = await this.findOrCreateGuest(manager, dto.propertyId, dto.guest, { isPublic });

      // ---- Phase 1: validate, lock and price every room (no booking writes) ----
      const prepared: PreparedRoom[] = [];
      const ratePlanCache = new Map<string, RatePlan[]>();
      for (let idx = 0; idx < roomIds.length; idx++) {
        const roomId = roomIds[idx];

        const room = await manager.findOne(Room, {
          where: { id: roomId, property_id: dto.propertyId },
          relations: ['room_type'],
        });
        if (!room) throw new NotFoundException(`Room ${roomId} not found`);

        const guestCount = opts.guestCounts?.[idx] ?? dto.guestCount ?? 1;
        const maxOcc = room.room_type?.max_occupancy;
        if (!isChannel && maxOcc && guestCount > maxOcc) {
          throw new BadRequestException(
            `Guest count (${guestCount}) exceeds ${room.room_type?.name ?? 'room'} max occupancy (${maxOcc})`,
          );
        }

        if (!isChannel && !opts.quote) {
          await assertStayAllowed(
            this.inventoryService, room.room_type_id, dto.propertyId,
            dto.checkIn, dto.checkOut, nights, nightDates, property,
          );
        }

        // Lock availability rows (creating missing rows lazily) and verify.
        const rows = await this.lockAvailability(manager, roomId, nightDates);
        const unavailable = nightDates.filter((d) => {
          const row = rows.find((r) => this.normalizeDate(r.date) === d);
          return !row || row.status !== AvailabilityStatus.AVAILABLE;
        });
        if (unavailable.length) {
          throw new ConflictException({
            code: 'BOOK_DOUBLE_BOOKING',
            message: `Room ${roomId} is not available for the requested dates`,
            roomId,
            unavailableDates: unavailable,
          });
        }

        // Rate plan must belong to this property + room type.
        let modifier = 0;
        if (opts.ratePlanId && !opts.quote) {
          let plans = ratePlanCache.get(room.room_type_id);
          if (!plans) {
            plans = await this.ratePlansService.getActiveForRoomType(dto.propertyId, room.room_type_id);
            ratePlanCache.set(room.room_type_id, plans);
          }
          const plan = plans.find((p) => p.id === opts.ratePlanId);
          if (!plan) {
            throw new BadRequestException('Rate plan is not valid for this property or room type');
          }
          modifier = Number(plan.price_modifier_percent) || 0;
        }

        const subtotal = opts.quote
          ? opts.quote.total
          : opts.roomTotals
          ? opts.roomTotals[idx]
          : await this.priceStay(
              room.room_type_id, dto.propertyId, dto.checkIn, nights, guestCount, modifier,
            );
        prepared.push({ roomId, guestCount, subtotal, discount: 0, extras: 0 });
      }

      // ---- Packages (attached to the first room's booking) ----
      const packageLines: Array<{ pkg: Package; quantity: number; unit: number; total: number }> = [];
      if (opts.packages?.length) {
        const merged = new Map<string, number>();
        for (const p of opts.packages) {
          if (!Number.isInteger(p.quantity) || p.quantity < 1) {
            throw new BadRequestException('Package quantity must be at least 1');
          }
          merged.set(p.packageId, (merged.get(p.packageId) ?? 0) + p.quantity);
        }
        const pkgs: Package[] = await manager.find(Package, {
          where: { id: In([...merged.keys()]), property_id: dto.propertyId, is_active: true },
        });
        for (const [packageId, quantity] of merged) {
          const pkg = pkgs.find((p) => p.id === packageId);
          if (!pkg || (isPublic && !pkg.available_at_booking)) {
            throw new BadRequestException(`Package ${packageId} is not available for this property`);
          }
          const unit = this.packageUnitPrice(pkg, nights, prepared[0].guestCount);
          packageLines.push({ pkg, quantity, unit, total: this.round2(unit * quantity) });
        }
        prepared[0].extras = this.round2(packageLines.reduce((s, l) => s + l.total, 0));
      }

      // ---- Promo code (invalid/expired/other property => 400, never silently dropped) ----
      const roomSubtotal = this.round2(prepared.reduce((s, p) => s + p.subtotal, 0));
      let totalDiscount = 0;
      if (opts.promoCode) {
        const validation = await this.promosService.validate(
          dto.propertyId, opts.promoCode, nights, roomSubtotal,
        );
        if (!validation.valid) {
          throw new BadRequestException(validation.reason || 'Promo code is not valid');
        }
        const applied = await this.promosService.applyDiscount(
          dto.propertyId, opts.promoCode, roomSubtotal,
        );
        totalDiscount = this.round2(Number(applied.discountAmount) || 0);
        await this.promosService.redeem(manager, dto.propertyId, opts.promoCode);
      }

      // ---- Total guards (C3) ----
      if (!Number.isFinite(roomSubtotal) || roomSubtotal < 0) {
        throw new BadRequestException('Computed booking total is invalid');
      }
      if (!Number.isFinite(totalDiscount) || totalDiscount < 0 || totalDiscount > roomSubtotal) {
        throw new BadRequestException('Discount cannot exceed the booking subtotal');
      }
      let remaining = totalDiscount;
      prepared.forEach((p, i) => {
        const isLast = i === prepared.length - 1;
        const share = roomSubtotal > 0 ? p.subtotal / roomSubtotal : 0;
        p.discount = isLast ? remaining : Math.min(this.round2(totalDiscount * share), remaining);
        remaining = this.round2(remaining - p.discount);
      });
      for (const p of prepared) {
        const total = this.round2(p.subtotal - p.discount + p.extras);
        if (!Number.isFinite(total) || total < 0 || p.discount > p.subtotal) {
          throw new BadRequestException('Computed booking total is invalid');
        }
      }

      // ---- Staff price override (permission checked by the controller) ----
      const overrideTotals: number[] | null =
        !isPublic && opts.totalOverride != null && Number.isFinite(opts.totalOverride) && opts.totalOverride >= 0
          ? (() => {
              const gross = prepared.reduce((s2, p) => s2 + p.subtotal - p.discount + p.extras, 0);
              let left = this.round2(opts.totalOverride!);
              return prepared.map((p, i) => {
                if (i === prepared.length - 1) return left;
                const share = gross > 0 ? (p.subtotal - p.discount + p.extras) / gross : 1 / prepared.length;
                const v = Math.min(this.round2(opts.totalOverride! * share), left);
                left = this.round2(left - v);
                return v;
              });
            })()
          : null;

      // ---- Phase 2: persist ----
      const bookings: Booking[] = [];
      for (let idx = 0; idx < prepared.length; idx++) {
        const p = prepared[idx];
        const net = this.round2(p.subtotal - p.discount);
        const totalPrice = overrideTotals ? overrideTotals[idx] : this.round2(net + p.extras);
        const overrideNote = overrideTotals
          ? `Price override: total set to ${totalPrice.toFixed(2)} (calculated ${this.round2(net + p.extras).toFixed(2)}) by user ${opts.overrideBy ?? 'unknown'}`
          : null;
        const refNumber = await generateBookingReference(manager);

        const booking = manager.create(Booking, {
          property_id: dto.propertyId,
          room_id: p.roomId,
          guest_id: guest.id,
          group_id: groupId,
          group_index: idx,
          reference_number: refNumber,
          check_in: dto.checkIn,
          check_out: dto.checkOut,
          nights,
          total_price: totalPrice,
          nightly_rate: this.round2((overrideTotals ? totalPrice - p.extras : net) / nights),
          status: opts.status ?? BookingStatus.CONFIRMED,
          source,
          guest_count: p.guestCount,
          special_requests: dto.specialRequests,
          internal_notes: [dto.internalNotes, overrideNote].filter(Boolean).join('\n') || undefined,
          rate_plan_id: opts.ratePlanId ?? null,
          promo_code: opts.promoCode && p.discount > 0 ? opts.promoCode.toUpperCase() : undefined,
          discount_amount: p.discount,
          deposit_amount: opts.quote?.deposit,
          request_id: opts.requestId ?? null,
        });
        const saved = await manager.save(booking);
        if (overrideTotals) {
          overrideAudit.push({
            bookingId: saved.id,
            referenceNumber: refNumber,
            calculated: this.round2(net + p.extras),
            total: totalPrice,
          });
        }

        await manager.query(
          `UPDATE room_availability
           SET status = 'booked', booking_id = $1, updated_at = NOW()
           WHERE room_id = $2
             AND date >= $3
             AND date < $4`,
          [saved.id, p.roomId, dto.checkIn, dto.checkOut],
        );

        if (idx === 0) {
          for (const line of packageLines) {
            await manager.save(
              manager.create(BookingPackage, {
                booking_id: saved.id,
                package_id: line.pkg.id,
                property_id: dto.propertyId,
                quantity: line.quantity,
                unit_price: line.unit,
                total_price: line.total,
                added_at_stage: 'booking',
              }),
            );
          }
        }

        const result = (await manager.findOne(Booking, {
          where: { id: saved.id },
          relations: ['guest', 'room', 'room.room_type'],
        })) as Booking;
        bookings.push(result);
      }

      await opts.afterCreate?.(manager, bookings[0]);
      return { bookings };
    });

    if (opts.totalOverride != null && !isPublic) {
      this.logger.warn(
        `Price override on new booking(s) in property ${dto.propertyId} by user ${opts.overrideBy ?? 'unknown'}: total ${opts.totalOverride}`,
      );
    }
    // B34: every staff price override lands in the audit log (post-commit).
    for (const o of overrideAudit) {
      try {
        await this.auditService?.log({
          propertyId: dto.propertyId,
          userId: opts.overrideBy,
          action: 'price_override',
          entityType: 'booking',
          entityId: o.bookingId,
          oldValues: { totalPrice: o.calculated },
          newValues: { totalPrice: o.total, referenceNumber: o.referenceNumber },
        });
      } catch (e) {
        this.logger.error(`Audit log for price override on ${o.bookingId} failed: ${e}`);
      }
    }

    // Tourism levy is charged on every non-OTA booking (B11).
    if (!isChannel) {
      await this.applyTourismLevy(property.id, created.bookings);
    }

    await opts.beforeNotify?.(created.bookings);

    // Emit only after commit so listeners can load the booking.
    for (const b of created.bookings) {
      this.eventEmitter.emit(
        BOOKING_EVENTS.CREATED,
        new BookingCreatedEvent(
          b.id, b.property_id, b.reference_number, b.source,
          b, b.room_id, b.guest_id, b.check_in, b.check_out,
        ),
      );
    }

    return isMultiRoom ? created.bookings : created.bookings[0];
  }

  // -- Quotes -----------------------------------------------------------------

  /** Price, stay rules and free rooms for one room type, using the same engine as booking. */
  async previewStay(
    propertyId: string,
    stay: { roomTypeId: string; ratePlanId?: string | null; checkIn: string; checkOut: string; guestCount: number },
  ) {
    const { roomTypeId, ratePlanId, checkIn, checkOut, guestCount } = stay;
    const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    const roomType = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId, is_active: true },
    });
    if (!roomType) throw new NotFoundException('Room type not found');
    const nights = this.calcNights(checkIn, checkOut);
    if (nights < 1) throw new BadRequestException('Check-out must be after check-in');
    if (checkIn < this.todayLocal(property.timezone)) {
      throw new BadRequestException('Check-in date cannot be in the past');
    }
    if (guestCount > roomType.max_occupancy) {
      throw new BadRequestException(`${roomType.name} sleeps at most ${roomType.max_occupancy}`);
    }

    let modifier = 0;
    if (ratePlanId) {
      const plans = await this.ratePlansService.getActiveForRoomType(propertyId, roomTypeId);
      const plan = plans.find((p) => p.id === ratePlanId);
      if (!plan) throw new BadRequestException('That rate plan does not apply to this room type');
      modifier = Number(plan.price_modifier_percent) || 0;
    }
    const restrictions = await loadStayRestrictions(
      this.inventoryService, roomTypeId, propertyId, checkIn, checkOut, this.dateRange(checkIn, checkOut),
    );
    const [total, freeRooms] = await Promise.all([
      this.priceStay(roomTypeId, propertyId, checkIn, nights, guestCount, modifier),
      this.countFreeRooms(propertyId, roomTypeId, checkIn, checkOut),
    ]);
    return {
      property,
      roomType,
      nights,
      total,
      freeRooms,
      restrictions: getStayRestrictionViolations(restrictions, nights, property),
    };
  }

  async countFreeRooms(propertyId: string, roomTypeId: string, checkIn: string, checkOut: string): Promise<number> {
    const [{ free }]: { free: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS free FROM rooms r
        WHERE r.property_id = $1 AND r.room_type_id = $2 AND r.is_active
          AND NOT EXISTS (
            SELECT 1 FROM room_availability a
             WHERE a.room_id = r.id AND a.date >= $3 AND a.date < $4 AND a.status <> 'available')`,
      [propertyId, roomTypeId, checkIn, checkOut],
    );
    return free;
  }

  /** Levy added to the guest's bill on top of the stay price; 0 when the property charges none. */
  async guestLevy(propertyId: string, nights: number, guestCount: number, total: number): Promise<number> {
    const settings = await this.tourismLevyService.getSettings(propertyId);
    if (!settings.enabled || settings.include_in_total === false) return 0;
    return this.tourismLevyService.calculateLevy(settings, nights, guestCount, total).levyAmount;
  }

  /** The levy as a fixed amount plus a percentage of the stay, for pages that total as the guest chooses. */
  private async publicLevy(propertyId: string, nights: number, guestCount: number) {
    const settings = await this.tourismLevyService.getSettings(propertyId);
    if (!settings?.enabled || settings.include_in_total === false) return null;
    const { levyAmount, rate } = this.tourismLevyService.calculateLevy(settings, nights, guestCount, 0);
    return {
      name: settings.levy_name,
      fixed: levyAmount,
      percent: settings.levy_type === LevyType.PERCENTAGE ? rate : 0,
    };
  }

  /** Books any free room of the quoted type at the agreed price. Pending until the deposit is paid. */
  async createBookingFromQuote(
    stay: {
      propertyId: string; roomTypeId: string; ratePlanId: string | null;
      checkIn: string; checkOut: string; guestCount: number;
      guest: GuestDto; specialRequests?: string;
    },
    quote: AgreedQuote,
    hooks: Required<Pick<CreateBookingOpts, 'beforeCreate' | 'afterCreate'>>,
  ): Promise<Booking> {
    const room = await this.findBestAvailableRoom(stay.propertyId, stay.roomTypeId, stay.checkIn, stay.checkOut);
    const booking = (await this.createBooking(
      {
        propertyId: stay.propertyId,
        roomId: room.id,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guest: stay.guest,
        guestCount: stay.guestCount,
        specialRequests: stay.specialRequests,
        internalNotes: 'Price agreed in a quote',
        source: BookingSource.DIRECT,
      },
      {
        ...hooks,
        isPublic: true,
        quote,
        ratePlanId: stay.ratePlanId ?? undefined,
        status: quote.deposit > 0 ? BookingStatus.PENDING : BookingStatus.CONFIRMED,
        beforeNotify: (bookings) => this.holdIfUnpayable(bookings),
      },
    )) as Booking;
    return booking;
  }

  /**
   * A guest who has no way to pay online needs time for the property to arrange
   * payment, not the short online-payment hold, and the owner has to know.
   */
  private async holdIfUnpayable(bookings: Booking[]) {
    const [first] = bookings;
    if (first.status !== BookingStatus.PENDING) return;
    try {
      const methods = await this.paymentsService.getPublicPaymentMethods(first.property_id);
      if (methods.payfast || methods.eft) return;
      const settings = await this.paymentsService.getSettings(first.property_id);
      const holdExpiresAt = await this.paymentsService.holdForEft(first, settings);
      for (const booking of bookings) booking.hold_expires_at = holdExpiresAt;
      this.eventEmitter.emit(
        PAYMENT_EVENTS.NO_METHOD,
        new PaymentNoMethodEvent(first.property_id, first.id, first.reference_number, holdExpiresAt),
      );
    } catch (err: any) {
      this.logger.error(`Could not extend the hold on booking ${first.id}: ${err?.message ?? err}`);
    }
  }

  private async saveConsent(manager: EntityManager, booking: Booking, client: { ip?: string; userAgent?: string }) {
    const consent = {
      guest_id: booking.guest_id,
      property_id: booking.property_id,
      consent_type: ConsentType.DATA_PROCESSING,
      status: ConsentStatus.GRANTED,
    };
    if (await manager.existsBy(GuestConsent, consent)) return;
    await manager.save(GuestConsent, {
      ...consent,
      purpose: consentPurpose(consent.consent_type),
      ip_address: client.ip,
      user_agent: client.userAgent,
    });
  }

  // -- Public booking (widget) — supports multi-room --------------------------

  async createPublicBooking(
    dto: PublicBookingDto,
    client: { ip?: string; userAgent?: string } = {},
  ): Promise<any> {
    const property = await this.propertiesRepo.findOne({
      where: { slug: dto.propertySlug, is_active: true, is_published: true },
    });
    if (!property) throw new NotFoundException('Property not found');

    const earlier = await this.findByRequest(property.id, dto);
    if (earlier) return this.publicBookingResult(property, earlier);
    try {
      return this.publicBookingResult(property, await this.bookPublic(property, dto, client));
    } catch (err) {
      // Two copies of one request can arrive together. The one that loses finds the winner's booking.
      const winner = await this.findByRequest(property.id, dto);
      if (winner) return this.publicBookingResult(property, winner);
      throw err;
    }
  }

  private async findByRequest(propertyId: string, dto: PublicBookingDto): Promise<Booking[] | null> {
    if (!dto.requestId) return null;
    const bookings = await this.bookingsRepo.find({
      where: { property_id: propertyId, request_id: dto.requestId },
      relations: ['guest', 'room', 'room.room_type'],
      order: { group_index: 'ASC' },
    });
    if (!bookings.length) return null;
    const sameGuest = bookings[0].guest?.email?.toLowerCase() === dto.guest.email?.trim().toLowerCase();
    if (!sameGuest || bookings.some((b) => b.status === BookingStatus.CANCELLED)) {
      throw new ConflictException('This booking request was already used. Please try again.');
    }
    const levies: Array<{ booking_id: string; total: string }> = await this.dataSource.query(
      'SELECT booking_id, SUM(total_levy) AS total FROM tourism_levy_records WHERE booking_id = ANY($1) GROUP BY booking_id',
      [bookings.map((b) => b.id)],
    );
    if (levies.length) {
      const settings = await this.tourismLevyService.getSettings(propertyId);
      for (const booking of bookings) {
        Object.assign(booking, {
          tourism_levy: Number(levies.find((l) => l.booking_id === booking.id)?.total ?? 0),
          tourism_levy_included: settings?.include_in_total !== false,
        });
      }
    }
    return bookings;
  }

  private async bookPublic(
    property: Property,
    dto: PublicBookingDto,
    client: { ip?: string; userAgent?: string },
  ): Promise<Booking[]> {

    // Guesthouse mode: guest picked a specific room
    // Hotel mode: guest picked a room type, system auto-assigns
    const resolvedRooms: { roomId: string; roomTypeId: string; guestCount?: number }[] = [];
    const usedRoomIds = new Set<string>();

    if (dto.roomId) {
      const room = await this.roomsRepo.findOne({
        where: { id: dto.roomId, property_id: property.id, is_active: true },
      });
      if (!room) throw new NotFoundException('Room not found');
      resolvedRooms.push({ roomId: room.id, roomTypeId: room.room_type_id, guestCount: dto.guestCount });
    } else {
      // Normalize: support both single roomTypeId and rooms array
      const roomSelections = dto.rooms?.length
        ? dto.rooms
        : dto.roomTypeId
          ? [{ roomTypeId: dto.roomTypeId, guestCount: dto.guestCount }]
          : (() => { throw new BadRequestException('Either roomTypeId, roomId, or rooms must be provided'); })();

      for (const sel of roomSelections) {
        const roomType = await this.roomTypesRepo.findOne({
          where: { id: sel.roomTypeId, property_id: property.id },
        });
        if (!roomType) throw new NotFoundException(`Room type ${sel.roomTypeId} not found`);
        if (sel.guestCount && sel.guestCount > roomType.max_occupancy) {
          throw new BadRequestException(
            `Guest count (${sel.guestCount}) exceeds ${roomType.name} max occupancy (${roomType.max_occupancy})`,
          );
        }

        const room = await this.findBestAvailableRoom(
          property.id,
          sel.roomTypeId,
          dto.checkIn,
          dto.checkOut,
          usedRoomIds,
        );
        usedRoomIds.add(room.id);
        resolvedRooms.push({ roomId: room.id, roomTypeId: sel.roomTypeId, guestCount: sel.guestCount });
      }
    }

    const needsDeposit = property.deposit_required && Number(property.deposit_percentage) > 0;

    // Single transaction: availability, restrictions, price, promo, packages.
    const bookingResult = await this.createBooking(
      {
        propertyId: property.id,
        roomIds: resolvedRooms.map((r) => r.roomId),
        checkIn: dto.checkIn,
        checkOut: dto.checkOut,
        guest: dto.guest,
        guestCount: dto.guestCount,
        specialRequests: dto.specialRequests,
        source: 'direct',
      },
      {
        isPublic: true,
        property,
        guestCounts: resolvedRooms.map((r) => r.guestCount ?? dto.guestCount ?? 1),
        requestId: dto.requestId,
        ratePlanId: dto.ratePlanId,
        packages: dto.packages,
        promoCode: dto.promoCode?.trim() || undefined,
        status: needsDeposit ? BookingStatus.PENDING : BookingStatus.CONFIRMED,
        afterCreate: async (manager, booking) => {
          if (dto.consent) await this.saveConsent(manager, booking, client);
        },
        beforeNotify: (created) => this.holdIfUnpayable(created),
      },
    );

    return Array.isArray(bookingResult) ? bookingResult : [bookingResult];
  }

  private async publicBookingResult(property: Property, bookings: Booking[]) {
    const isMultiRoom = bookings.length > 1;
    const needsDeposit = property.deposit_required && Number(property.deposit_percentage) > 0;
    const totalDiscountAmount = this.round2(
      bookings.reduce((sum, b) => sum + Number(b.discount_amount || 0), 0),
    );

    // Tourism levy was recorded/charged by createBooking (B11). When it is
    // included in the total it is part of what the guest owes.
    const totalTourismLevy = this.round2(
      bookings.reduce((s, b) => s + (Number((b as any).tourism_levy) || 0), 0),
    );
    const includedLevy = this.round2(
      bookings.reduce(
        (s, b) => s + ((b as any).tourism_levy_included ? Number((b as any).tourism_levy) || 0 : 0),
        0,
      ),
    );

    // Deposit stays a percentage of the stay price; the levy is collected with the balance.
    const grandTotal = this.round2(
      bookings.reduce((sum, b) => sum + Number(b.total_price), 0) + includedLevy,
    );
    const pct = Math.max(0, Math.min(100, Number(property.deposit_percentage) || 0));
    // The deposit is stored on each booking, to the cent. It is the single
    // value used by the API response, payment initiation (calcAmount) and the
    // auto-confirm listener. Previously it was only returned (in whole rand)
    // and never saved, so payments fell back to a hard-coded 50%.
    let depositAmount = 0;
    if (needsDeposit) {
      for (const b of bookings) {
        const deposit = Math.round(Number(b.total_price) * pct) / 100;
        b.deposit_amount = deposit;
        depositAmount += Math.round(deposit * 100);
        await this.bookingsRepo.update(b.id, { deposit_amount: deposit });
      }
      depositAmount = depositAmount / 100;
    }

    if (isMultiRoom) {
      return {
        groupId: bookings[0].group_id,
        bookings: bookings.map(toGuestBooking),
        status: bookings[0].status,
        holdExpiresAt: holdExpiryOf(bookings[0]),
        totalPrice: grandTotal,
        depositRequired: needsDeposit,
        depositAmount,
        discountAmount: totalDiscountAmount,
        tourismLevy: totalTourismLevy,
        tourismLevyIncluded: includedLevy > 0,
        grandTotal,
      };
    }

    return {
      ...toGuestBooking(bookings[0]),
      holdExpiresAt: holdExpiryOf(bookings[0]),
      depositRequired: needsDeposit,
      depositAmount,
      discountAmount: totalDiscountAmount,
      tourismLevy: totalTourismLevy,
      tourismLevyIncluded: includedLevy > 0,
      grandTotal,
    };
  }

  // -- Public availability check --------------------------------------------

  async checkPublicAvailability(
    slug: string,
    checkIn: string,
    checkOut: string,
    guests?: number,
  ) {
    const property = await this.propertiesRepo.findOne({
      where: { slug, is_active: true, is_published: true },
    });
    if (!property) throw new NotFoundException('Property not found');

    const nights = this.calcNights(checkIn, checkOut);
    if (nights < 1) throw new BadRequestException('Invalid date range');

    const roomTypes = await this.roomTypesRepo.find({
      where: { property_id: property.id, is_active: true },
      relations: ['amenities', 'rooms'],
    });

    const filteredTypes = guests
      ? roomTypes.filter((rt) => rt.max_occupancy >= guests)
      : roomTypes;

    const allRoomIds = filteredTypes.flatMap((rt) =>
      rt.rooms.filter((r) => r.is_active).map((r) => r.id),
    );

    let blockedRoomIds: Set<string> = new Set();
    if (allRoomIds.length > 0) {
      const blockedRows = await this.availabilityRepo
        .createQueryBuilder('a')
        .select('DISTINCT a.room_id', 'room_id')
        .where('a.room_id IN (:...roomIds)', { roomIds: allRoomIds })
        .andWhere('a.date >= :start AND a.date < :end', {
          start: checkIn,
          end: checkOut,
        })
        .andWhere('a.status != :avail', {
          avail: AvailabilityStatus.AVAILABLE,
        })
        .getRawMany();
      blockedRoomIds = new Set(blockedRows.map((r) => r.room_id));
    }

    const nightDates = this.dateRange(checkIn, checkOut);

    const result: Array<{
      roomTypeId: string;
      roomTypeName: string;
      description: string;
      amenities: string[];
      photos: string[];
      nightlyRate: number;
      totalPrice: number;
      availableCount: number;
      maxOccupancy: number;
      rooms: Array<{ id: string; name: string; floor: string | null; photos: string[] }>;
    }> = [];

    for (const rt of filteredTypes) {
      const availableRooms = rt.rooms
        .filter((r) => r.is_active)
        .filter((r) => !blockedRoomIds.has(r.id));
      const availableCount = availableRooms.length;

      if (availableCount > 0) {
        // Same restriction check as booking creation (shared function).
        const restrictions = await loadStayRestrictions(
          this.inventoryService, rt.id, property.id, checkIn, checkOut, nightDates,
        );
        if (getStayRestrictionViolations(restrictions, nights, property).length) continue;

        const queryGuests = guests ?? 1;
        const totalPrice = await this.priceStay(
          rt.id, property.id, checkIn, nights, queryGuests, 0,
        );
        const nightlyRate = Math.round((totalPrice / nights) * 100) / 100;

        result.push({
          roomTypeId: rt.id,
          roomTypeName: rt.name,
          description: rt.description,
          amenities: rt.amenities.map((a) => a.amenity),
          photos: rt.photos || [],
          nightlyRate,
          totalPrice,
          availableCount,
          maxOccupancy: rt.max_occupancy,
          rooms: availableRooms.map((r) => ({
            id: r.id,
            name: r.name,
            floor: r.floor,
            photos: r.photos || [],
          })),
        });
      }
    }

    return {
      checkIn,
      checkOut,
      nights,
      availableRooms: result,
      levy: await this.publicLevy(property.id, nights, guests ?? 1),
    };
  }

  // -- Public property info -------------------------------------------------

  async getGuestbook(slug: string, sessionBookingId?: string | null) {
    const property = await this.propertiesRepo.findOne({
      where: { slug, is_active: true },
    });
    if (!property) throw new NotFoundException('Property not found');

    // The wifi password is only released to a valid guest session for this property.
    let hasSession = false;
    if (sessionBookingId) {
      const b = await this.bookingsRepo.findOne({
        where: { id: sessionBookingId, property_id: property.id },
      });
      hasSession = !!b;
    }
    if (!property.is_published && !hasSession) throw new NotFoundException('Property not found');

    return {
      propertyName: property.name,
      wifiName: property.wifi_name || null,
      wifiPassword: hasSession ? property.wifi_password || null : null,
      wifiPasswordHidden: !hasSession,
      houseRules: property.house_rules || null,
      localTips: property.local_tips || null,
      emergencyContact: property.emergency_contact || null,
      checkInTime: property.check_in_time,
      checkOutTime: property.check_out_time,
      address: [property.address_line1, property.city, property.province]
        .filter(Boolean)
        .join(', '),
      phone: property.phone || null,
    };
  }

  async getPublicProperty(slug: string) {
    const property = await this.propertiesRepo.findOne({
      where: { slug, is_active: true, is_published: true },
    });
    if (!property) throw new NotFoundException('Property not found');

    const roomTypes = await this.roomTypesRepo.find({
      where: { property_id: property.id, is_active: true },
      relations: ['amenities'],
      order: { sort_order: 'ASC' },
    });

    return {
      name: property.name,
      description: property.description,
      coverImage: property.cover_image_url,
      photos: property.photos || [],
      location: [property.city, property.province]
        .filter(Boolean)
        .join(', '),
      checkInTime: property.check_in_time,
      checkOutTime: property.check_out_time,
      bookingMode: property.booking_mode || 'hotel',
      googleAnalyticsId: property.google_analytics_id || null,
      depositRequired: property.deposit_required || false,
      depositPercentage: property.deposit_required ? Number(property.deposit_percentage) : 0,
      cancellationPolicy: property.cancellation_policy || null,
      currency: property.currency || 'ZAR',
      maxOccupancyLimit: Math.max(...roomTypes.map((rt) => rt.max_occupancy), 1),
      roomTypes: roomTypes.map((rt) => ({
        id: rt.id,
        name: rt.name,
        description: rt.description,
        basePrice: Number(rt.base_price),
        maxOccupancy: rt.max_occupancy,
        baseOccupancy: rt.base_occupancy || rt.max_occupancy,
        childRate: rt.child_rate ? Number(rt.child_rate) : null,
        extraPersonRate: rt.extra_person_rate ? Number(rt.extra_person_rate) : null,
        photos: rt.photos || [],
        amenities: rt.amenities.map((a) => a.amenity),
      })),
    };
  }

  async getPublicRatePlans(slug: string) {
    const property = await this.propertiesRepo.findOne({
      where: { slug, is_active: true, is_published: true },
    });
    if (!property) throw new NotFoundException('Property not found');

    const roomTypes = await this.roomTypesRepo.find({
      where: { property_id: property.id, is_active: true },
    });

    const result: Record<string, any[]> = {};
    for (const rt of roomTypes) {
      const plans = await this.ratePlansService.getActiveForRoomType(property.id, rt.id);
      if (plans.length > 0) {
        result[rt.id] = plans.map((rp) => ({
          id: rp.id,
          name: rp.name,
          description: rp.description,
          priceModifierPercent: Number(rp.price_modifier_percent),
          cancellationPolicy: rp.cancellation_policy,
          freeCancellationDays: rp.free_cancellation_days,
          includesBreakfast: rp.includes_breakfast,
          includesParking: rp.includes_parking,
          includesWifi: rp.includes_wifi,
          inclusions: rp.inclusions || [],
        }));
      }
    }
    return result;
  }

  // -- List bookings --------------------------------------------------------

  async listBookings(
    propertyId: string,
    query: {
      status?: string;
      source?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.bookingsRepo
      .createQueryBuilder('b')
      .leftJoinAndSelect('b.guest', 'g')
      .leftJoinAndSelect('b.room', 'r')
      .where('b.property_id = :propertyId', { propertyId });

    if (query.status) qb.andWhere('b.status = :status', { status: query.status });
    if (query.source) qb.andWhere('b.source = :source', { source: query.source });
    if (query.startDate) qb.andWhere('b.check_in >= :start', { start: query.startDate });
    if (query.endDate) qb.andWhere('b.check_out <= :end', { end: query.endDate });
    if (query.search) {
      qb.andWhere(
        '(b.reference_number ILIKE :s OR g.first_name ILIKE :s OR g.last_name ILIKE :s)',
        { s: `%${query.search}%` },
      );
    }

    qb.orderBy('b.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  // -- Get single booking ---------------------------------------------------

  async getBooking(bookingId: string, propertyId: string): Promise<Booking> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest', 'room', 'room.room_type', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  // -- Get booking group ----------------------------------------------------

  async getBookingGroup(groupId: string, propertyId: string): Promise<Booking[]> {
    const bookings = await this.bookingsRepo.find({
      where: { group_id: groupId, property_id: propertyId },
      relations: ['guest', 'room', 'room.room_type', 'property'],
      order: { group_index: 'ASC' },
    });
    if (!bookings.length) throw new NotFoundException('Booking group not found');
    return bookings;
  }

  // -- Update booking -------------------------------------------------------

  async updateBooking(
    bookingId: string,
    dto: UpdateBookingDto,
    propertyId: string,
  ): Promise<Booking> {
    const booking = await this.getBooking(bookingId, propertyId);
    const snapshot = {
      check_in: booking.check_in,
      check_out: booking.check_out,
      guest_count: booking.guest_count,
      special_requests: booking.special_requests,
      total_price: booking.total_price,
    };

    const newCheckIn = dto.checkIn ?? booking.check_in;
    const newCheckOut = dto.checkOut ?? booking.check_out;
    const datesChanged =
      this.normalizeDate(newCheckIn) !== this.normalizeDate(booking.check_in) ||
      this.normalizeDate(newCheckOut) !== this.normalizeDate(booking.check_out);
    const guestCountChanged = !!dto.guestCount && dto.guestCount !== booking.guest_count;

    // A closed booking can only have its notes edited.
    const isClosed = [
      BookingStatus.CANCELLED,
      BookingStatus.CHECKED_OUT,
      BookingStatus.NO_SHOW,
    ].includes(booking.status);
    if (isClosed && (datesChanged || guestCountChanged)) {
      throw new BadRequestException(
        `A ${booking.status} booking cannot be re-dated or modified (notes only)`,
      );
    }
    if (
      booking.status === BookingStatus.CHECKED_IN &&
      this.normalizeDate(newCheckIn) !== this.normalizeDate(booking.check_in)
    ) {
      throw new BadRequestException('The check-in date of a checked-in booking cannot be changed');
    }

    if (guestCountChanged) {
      const room = await this.roomsRepo.findOne({
        where: { id: booking.room_id, property_id: propertyId },
        relations: ['room_type'],
      });
      const maxOcc = room?.room_type?.max_occupancy;
      if (maxOcc && dto.guestCount! > maxOcc) {
        throw new BadRequestException(
          `Guest count (${dto.guestCount}) exceeds ${room?.room_type?.name ?? 'room'} max occupancy (${maxOcc})`,
        );
      }
    }

    if (datesChanged) {
      const nights = this.calcNights(newCheckIn, newCheckOut);
      if (nights < 1) throw new BadRequestException('Invalid dates');
      if (
        !dto.allowBackdate &&
        this.normalizeDate(newCheckIn) !== this.normalizeDate(booking.check_in) &&
        this.normalizeDate(newCheckIn) < this.todayLocal(booking.property?.timezone)
      ) {
        throw new BadRequestException('Check-in date cannot be moved into the past');
      }
      const nightDates = this.dateRange(newCheckIn, newCheckOut);
      const isChannel = OTA_SOURCES.has(String(booking.source));

      const room = await this.roomsRepo.findOne({
        where: { id: booking.room_id, property_id: propertyId },
        relations: ['room_type'],
      });
      if (!room) throw new NotFoundException('Room not found');
      const guestCount = dto.guestCount ?? booking.guest_count;

      if (!isChannel) {
        const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });
        await assertStayAllowed(
          this.inventoryService, room.room_type_id, propertyId,
          newCheckIn, newCheckOut, nights, nightDates, property,
        );
      }

      // Re-price modifier from the stored rate plan (if any).
      let modifier = 0;
      if (booking.rate_plan_id) {
        try {
          const plan = await this.ratePlansService.getOne(propertyId, booking.rate_plan_id);
          modifier = Number(plan.price_modifier_percent) || 0;
        } catch {
          modifier = 0;
        }
      }

      const result = await runSerializable(this.dataSource, async (manager) => {
        // Release old availability
        await manager.query(
          `UPDATE room_availability
           SET status = 'available', booking_id = NULL, updated_at = NOW()
           WHERE booking_id = $1`,
          [bookingId],
        );

        // Lock + verify new dates (missing rows are created lazily)
        const rows = await this.lockAvailability(manager, booking.room_id, nightDates);
        const unavailable = nightDates.filter((d) => {
          const r = rows.find((row) => this.normalizeDate(row.date) === d);
          return !r || r.status !== AvailabilityStatus.AVAILABLE;
        });
        if (unavailable.length) {
          throw new ConflictException({
            code: 'BOOK_DOUBLE_BOOKING',
            message: 'Room not available for modified dates',
            unavailableDates: unavailable,
          });
        }

        // Re-price: new room subtotal, preserving the booking's discount ratio
        // and any packages already attached.
        const newSubtotal = await this.priceStay(
          room.room_type_id, propertyId, newCheckIn, nights, guestCount, modifier,
        );
        const pkgRes = await manager.query(
          // Packages added after booking are charged through the folio (B9)
          // and are not part of total_price, so they are excluded here.
          `SELECT COALESCE(SUM(bp.total_price), 0) AS s
             FROM booking_packages bp
            WHERE bp.booking_id = $1
              AND NOT EXISTS (
                SELECT 1 FROM folio_items f
                 WHERE f.booking_id = bp.booking_id
                   AND f.notes = 'booking_package:' || bp.id::text
              )`,
          [bookingId],
        );
        const packagesTotal = Number(pkgRes?.[0]?.s) || 0;
        const oldDiscount = Number(booking.discount_amount) || 0;
        const oldSubtotal = Number(booking.total_price) - packagesTotal + oldDiscount;
        const ratio = oldDiscount > 0 && oldSubtotal > 0 ? Math.min(1, oldDiscount / oldSubtotal) : 0;
        const discount = this.round2(newSubtotal * ratio);
        const net = this.round2(newSubtotal - discount);
        const total = this.round2(net + packagesTotal);
        if (!Number.isFinite(total) || total < 0 || discount > newSubtotal) {
          throw new BadRequestException('Computed booking total is invalid');
        }

        booking.check_in = newCheckIn;
        booking.check_out = newCheckOut;
        booking.nights = nights;
        booking.nightly_rate = this.round2(net / nights);
        booking.discount_amount = discount;
        booking.total_price = total;
        if (dto.guestCount) booking.guest_count = dto.guestCount;
        if (dto.specialRequests !== undefined)
          booking.special_requests = dto.specialRequests;
        if (dto.internalNotes !== undefined)
          booking.internal_notes = dto.internalNotes;
        await manager.save(booking);

        await manager.query(
          `UPDATE room_availability
           SET status = 'booked', booking_id = $1, updated_at = NOW()
           WHERE room_id = $2 AND date >= $3 AND date < $4`,
          [bookingId, booking.room_id, newCheckIn, newCheckOut],
        );

        return booking;
      });

      this.emitModifiedEvent(result, snapshot);
      return result;
    }

    // Simple field updates (no date change)
    if (dto.guestCount) booking.guest_count = dto.guestCount;
    if (dto.specialRequests !== undefined)
      booking.special_requests = dto.specialRequests;
    if (dto.internalNotes !== undefined)
      booking.internal_notes = dto.internalNotes;
    const saved = await this.bookingsRepo.save(booking);
    this.emitModifiedEvent(saved, snapshot);
    return saved;
  }

  // -- Status transitions ---------------------------------------------------

  async updateStatus(
    bookingId: string,
    dto: UpdateStatusDto,
    propertyId: string,
  ): Promise<Booking & { balance?: number }> {
    const booking = await this.getBooking(bookingId, propertyId);
    const oldStatus = booking.status;
    const allowed = VALID_TRANSITIONS[booking.status];
    if (!allowed || !allowed.includes(dto.status)) {
      throw new BadRequestException(
        `Cannot transition from '${booking.status}' to '${dto.status}'`,
      );
    }

    const today = this.todayLocal(booking.property?.timezone);

    // Check-in more than 1 day before arrival is rejected.
    if (dto.status === BookingStatus.CHECKED_IN) {
      const earliest = this.addDays(this.normalizeDate(booking.check_in), -1);
      if (today < earliest) {
        throw new BadRequestException(
          `Too early to check in: arrival is ${this.normalizeDate(booking.check_in)} (check-in opens 1 day before)`,
        );
      }
    }

    // Checkout with an outstanding balance needs an explicit force flag.
    let balance: number | undefined;
    if (dto.status === BookingStatus.CHECKED_OUT) {
      const summary = await this.paymentsService.getBookingPaymentSummary(bookingId, propertyId);
      balance = Number(summary.balance) || 0;
      if (balance > 0.005 && !(dto.force || dto.allowBalance)) {
        throw new BadRequestException({
          code: 'OUTSTANDING_BALANCE',
          message: `Booking has an outstanding balance of ${balance.toFixed(2)}. Settle it or pass force=true to check out anyway.`,
          balance,
          bookingId,
        });
      }
    }

    // Early checkout (B8): shorten check_out so the GiST exclusion constraint
    // releases the unslept nights too. The departure is never moved before
    // check_in + 1 (chk_booking_dates). total_price is deliberately kept: the
    // guest was sold the full stay and any refund/discount is a staff decision
    // posted through the folio, so no money changes silently.
    let earlyCheckout: { from: string; to: string } | null = null;
    if (dto.status === BookingStatus.CHECKED_OUT) {
      const origOut = this.normalizeDate(booking.check_out);
      const minOut = this.addDays(this.normalizeDate(booking.check_in), 1);
      const newOut = today > minOut ? today : minOut;
      if (newOut < origOut) earlyCheckout = { from: origOut, to: newOut };
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      booking.status = dto.status;
      if (earlyCheckout) {
        booking.check_out = earlyCheckout.to;
        booking.nights = this.calcNights(this.normalizeDate(booking.check_in), earlyCheckout.to);
        booking.internal_notes = [
          booking.internal_notes,
          `Early checkout: departure moved from ${earlyCheckout.from} to ${earlyCheckout.to} (total unchanged)`,
        ].filter(Boolean).join('\n');
      }
      const s = await manager.save(booking);

      if (dto.status === BookingStatus.NO_SHOW) {
        // Release every night held by this booking.
        await manager.query(
          `UPDATE room_availability
           SET status = 'available', booking_id = NULL, updated_at = NOW()
           WHERE booking_id = $1`,
          [bookingId],
        );
      } else if (earlyCheckout) {
        // Release exactly the nights the shortened booking no longer covers.
        await manager.query(
          `UPDATE room_availability
           SET status = 'available', booking_id = NULL, updated_at = NOW()
           WHERE booking_id = $1 AND date >= $2`,
          [bookingId, earlyCheckout.to],
        );
      }
      return s;
    });

    if (oldStatus !== dto.status) {
      this.eventEmitter.emit(
        BOOKING_EVENTS.MODIFIED,
        new BookingModifiedEvent(saved.id, {
          status: { old: oldStatus, new: dto.status },
        }, saved.property_id),
      );

      if (dto.status === BookingStatus.CHECKED_IN) {
        if ((dto.idNumber || dto.idType) && booking.guest_id) {
          try {
            // Entity save so the encrypting transformer on id_number applies.
            const guest =
              booking.guest ??
              (await this.guestsRepo.findOne({
                where: { id: booking.guest_id, property_id: booking.property_id },
              }));
            if (guest) {
              if (dto.idNumber) guest.id_number = dto.idNumber;
              if (dto.idType) guest.id_type = dto.idType;
              await this.guestsRepo.save(guest);
            }
          } catch (e) { this.logger.warn(`Guest ID update failed (best-effort): ${e}`); }
        }
        if (dto.checkInNotes) {
          booking.internal_notes = [booking.internal_notes, `Check-in: ${dto.checkInNotes}`].filter(Boolean).join('\n');
          await this.bookingsRepo.save(booking);
        }
        this.eventEmitter.emit(BOOKING_EVENTS.CHECKED_IN, {
          bookingId: saved.id,
          propertyId: saved.property_id,
        });
      }

      if (dto.status === BookingStatus.CHECKED_OUT) {
        this.updateGuestStatsOnCheckout(saved.id);
        this.eventEmitter.emit(BOOKING_EVENTS.CHECKED_OUT, {
          bookingId: saved.id,
          propertyId: saved.property_id,
        });
      }
    }

    if (balance !== undefined) (saved as any).balance = balance;
    return saved;
  }

  // -- Cancel (single booking) ----------------------------------------------

  async cancelBooking(
    bookingId: string,
    dto: CancelBookingDto,
    propertyId: string,
  ): Promise<Booking> {
    const booking = await this.getBooking(bookingId, propertyId);
    const allowed = VALID_TRANSITIONS[booking.status];
    if (!allowed || !allowed.includes(BookingStatus.CANCELLED)) {
      throw new BadRequestException(
        `Cannot cancel booking in '${booking.status}' status`,
      );
    }

    const result = await this.dataSource.transaction(async (manager) => {
      booking.status = BookingStatus.CANCELLED;
      booking.cancelled_at = new Date();
      booking.cancellation_reason = dto.reason ?? (null as any);
      await manager.save(booking);

      // Release availability
      await manager.query(
        `UPDATE room_availability
         SET status = 'available', booking_id = NULL, updated_at = NOW()
         WHERE booking_id = $1`,
        [bookingId],
      );

      return booking;
    });

    // After commit
    this.eventEmitter.emit(
      BOOKING_EVENTS.CANCELLED,
      new BookingCancelledEvent(result.id, dto.reason, result.property_id),
    );

    return result;
  }

  // -- Cancel entire group --------------------------------------------------

  async cancelBookingGroup(
    groupId: string,
    dto: CancelBookingDto,
    propertyId: string,
  ): Promise<Booking[]> {
    const bookings = await this.getBookingGroup(groupId, propertyId);
    const results: Booking[] = [];

    for (const booking of bookings) {
      const allowed = VALID_TRANSITIONS[booking.status];
      if (allowed && allowed.includes(BookingStatus.CANCELLED)) {
        const cancelled = await this.cancelBooking(booking.id, dto, booking.property_id);
        results.push(cancelled);
      } else {
        results.push(booking);
      }
    }

    return results;
  }

  // -- Guest portal (public lookup) -----------------------------------------

  async lookupBooking(referenceNumber: string, email: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'room', 'room.room_type', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (
      booking.guest?.email?.toLowerCase() !== email.toLowerCase()
    ) {
      throw new NotFoundException('Booking not found');
    }

    const base = this.formatBookingForGuest(booking);

    // Include payment summary
    try {
      const summary = await this.paymentsService.getBookingPaymentSummary(
        booking.id,
        booking.property_id,
      );
      (base as any).paymentSummary = {
        // totalOwed = room + folio charges (packages added later, tourism levy).
        totalOwed: (summary as any).totalOwed ?? Number(booking.total_price),
        totalPaid: summary.totalPaid,
        balance: summary.balance,
        fullyPaid: summary.fullyPaid,
      };
    } catch (e) {
      this.logger.warn(`Payment summary lookup failed, using fallback: ${e}`);
      (base as any).paymentSummary = {
        totalPaid: 0,
        balance: Number(booking.total_price),
        fullyPaid: false,
      };
    }

    // If part of a group, include sibling bookings
    if (booking.group_id) {
      const siblings = await this.bookingsRepo.find({
        where: { group_id: booking.group_id },
        relations: ['room', 'room.room_type'],
        order: { group_index: 'ASC' },
      });
      base.group = {
        groupId: booking.group_id,
        totalRooms: siblings.length,
        rooms: siblings.map((s) => ({
          bookingId: s.id,
          referenceNumber: s.reference_number,
          roomName: s.room?.room_type?.name,
          roomNumber: s.room?.name,
          status: s.status,
          totalPrice: Number(s.total_price),
        })),
        grandTotal: siblings.reduce((sum, s) => sum + Number(s.total_price), 0),
      };
      base.depositAmount = this.sumDeposits(siblings);
    }

    return base;
  }

  async initiatePublicPayment(referenceNumber: string, email: string, paymentType: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guest?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException('Booking not found');
    }

    if (booking.status === BookingStatus.CANCELLED || booking.status === BookingStatus.NO_SHOW) {
      throw new ConflictException(
        'This booking is no longer active, so it cannot be paid. Please contact the property.',
      );
    }

    const settings = await this.paymentsService.getSettings(booking.property_id);
    const group = booking.group_id
      ? await this.bookingsRepo.find({ where: { group_id: booking.group_id } })
      : [booking];
    const depositAmount = this.sumDeposits(group);

    const methods = await this.paymentsService.getPublicPaymentMethods(booking.property_id);
    if (paymentType === 'eft' || (!methods.payfast && methods.eft)) {
      if (!methods.eft) {
        throw new BadRequestException('Online payment not configured');
      }
      return {
        eftDetails: {
          bankName: settings.eft_bank_name,
          accountHolder: settings.eft_account_holder,
          accountNumber: settings.eft_account_number,
          branchCode: settings.eft_branch_code,
          reference: booking.reference_number,
        },
        status: booking.status,
        holdExpiresAt: await this.paymentsService.holdForEft(booking, settings),
        depositAmount,
      };
    }

    if (methods.payfast) {
      const viaSnapscan = paymentType === 'snapscan';
      const payment = {
        bookingId: booking.id,
        paymentType:
          viaSnapscan || !paymentType
            ? await this.paymentsService.nextPaymentType(booking)
            : (paymentType as PaymentType),
      };
      const result = viaSnapscan
        ? await this.paymentsService.initiateSnapscan(booking.property_id, payment)
        : await this.paymentsService.initiatePayfast(booking.property_id, payment);
      return {
        redirectUrl: result.redirectUrl,
        status: booking.status,
        holdExpiresAt: holdExpiryOf(booking),
        depositAmount,
      };
    }

    throw new BadRequestException('Online payment not configured');
  }

  async guestCancelBooking(
    referenceNumber: string,
    email: string,
    reason?: string,
    cancelGroup?: boolean,
  ) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guest?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException('Booking not found');
    }

    if (cancelGroup && booking.group_id) {
      const cancelled = await this.cancelBookingGroup(
        booking.group_id,
        { reason: reason || 'Cancelled by guest' },
        booking.property_id,
      );
      return cancelled.map(toGuestBooking);
    }

    return toGuestBooking(
      await this.cancelBooking(
        booking.id,
        { reason: reason || 'Cancelled by guest' },
        booking.property_id,
      ),
    );
  }

  // -- Online check-in (public) ---------------------------------------------

  /** referenceNumber/email come from the verified guest session (audit N5). */
  async onlineCheckIn(referenceNumber: string, email: string, dto: OnlineCheckInDto) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'room', 'room.room_type', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guest?.email?.toLowerCase() !== (email || '').toLowerCase()) {
      throw new NotFoundException('Booking not found');
    }

    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Online check-in is only available for confirmed bookings (current status: ${booking.status})`,
      );
    }

    if (booking.online_check_in_completed) {
      throw new BadRequestException('Online check-in has already been completed for this booking');
    }

    booking.expected_arrival_time = dto.expectedArrivalTime ?? (null as any);
    booking.vehicle_registration = dto.vehicleRegistration ?? (null as any);
    booking.num_vehicles = dto.numVehicles ?? (null as any);
    booking.dietary_requirements = dto.dietaryRequirements ?? (null as any);
    booking.online_check_in_completed = true;
    booking.online_check_in_at = new Date();

    if (dto.specialRequests) {
      booking.special_requests = booking.special_requests
        ? `${booking.special_requests}\n${dto.specialRequests}`
        : dto.specialRequests;
    }

    if (dto.idNumber && booking.guest) {
      booking.guest.id_number = dto.idNumber;
      await this.guestsRepo.save(booking.guest);
    }

    await this.bookingsRepo.save(booking);

    // If part of a group, apply check-in details to all sibling bookings
    if (booking.group_id) {
      const siblings = await this.bookingsRepo.find({
        where: { group_id: booking.group_id },
      });
      for (const sibling of siblings) {
        if (sibling.id === booking.id) continue;
        if (sibling.status !== BookingStatus.CONFIRMED) continue;
        if (sibling.online_check_in_completed) continue;

        sibling.expected_arrival_time = booking.expected_arrival_time;
        sibling.vehicle_registration = booking.vehicle_registration;
        sibling.num_vehicles = booking.num_vehicles;
        sibling.dietary_requirements = booking.dietary_requirements;
        sibling.online_check_in_completed = true;
        sibling.online_check_in_at = new Date();
        if (dto.specialRequests) {
          sibling.special_requests = sibling.special_requests
            ? `${sibling.special_requests}\n${dto.specialRequests}`
            : dto.specialRequests;
        }
        await this.bookingsRepo.save(sibling);
      }
    }

    return {
      success: true,
      message: 'Online check-in completed successfully',
      referenceNumber: booking.reference_number,
      expectedArrivalTime: booking.expected_arrival_time,
      checkInDate: booking.check_in,
      propertyName: booking.property?.name,
    };
  }

  // -- Guest self-service modification ----------------------------------------

  async guestModifyBooking(
    referenceNumber: string,
    email: string,
    dto: { checkIn?: string; checkOut?: string; guestCount?: number; specialRequests?: string },
  ) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'room', 'room.room_type', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guest?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException('Booking not found');
    }

    if (booking.status !== BookingStatus.CONFIRMED && booking.status !== BookingStatus.PENDING) {
      throw new BadRequestException(
        `Booking modifications are only allowed for pending or confirmed bookings (current: ${booking.status})`,
      );
    }

    const checkIn = new Date(booking.check_in);
    const now = new Date();
    const daysUntilCheckIn = Math.ceil((checkIn.getTime() - now.getTime()) / 86_400_000);
    if (daysUntilCheckIn < 2) {
      throw new BadRequestException('Booking modifications must be made at least 48 hours before check-in');
    }

    const updateDto: UpdateBookingDto = {};
    if (dto.checkIn) updateDto.checkIn = dto.checkIn;
    if (dto.checkOut) updateDto.checkOut = dto.checkOut;
    if (dto.guestCount) updateDto.guestCount = dto.guestCount;
    if (dto.specialRequests !== undefined) updateDto.specialRequests = dto.specialRequests;

    const updated = await this.updateBooking(booking.id, updateDto, booking.property_id);

    return this.formatBookingForGuest(
      await this.bookingsRepo.findOne({
        where: { id: updated.id },
        relations: ['guest', 'room', 'room.room_type', 'property'],
      }) as Booking,
    );
  }

  // -- Tourism levy (B11) ---------------------------------------------------

  /**
   * Records the levy for each booking and, when the setting says
   * include_in_total, charges it to the guest as a folio line. Folio lines are
   * part of the booking ledger, so the levy reaches the balance, the payment
   * summary and the invoice. Best-effort: a levy failure never fails a booking.
   * Sets `tourism_levy` / `tourism_levy_included` (not persisted) on each booking.
   */
  private async applyTourismLevy(propertyId: string, bookings: Booking[]): Promise<void> {
    let settings: any;
    try {
      settings = await this.tourismLevyService.getSettings(propertyId);
    } catch (e) {
      this.logger.warn(`Tourism levy settings lookup failed: ${e}`);
      return;
    }
    if (!settings?.enabled) return;
    const included = settings.include_in_total !== false;

    for (const b of bookings) {
      try {
        const checkIn = this.normalizeDate(b.check_in);
        const checkOut = this.normalizeDate(b.check_out);
        const nights = this.calcNights(checkIn, checkOut);
        const { levyAmount, rate } = this.tourismLevyService.calculateLevy(
          settings, nights, b.guest_count, Number(b.total_price),
        );
        if (!(levyAmount > 0)) continue;
        const record = await this.tourismLevyService.createRecord({
          propertyId, bookingId: b.id, guestId: b.guest_id,
          levyName: settings.levy_name, levyType: settings.levy_type,
          nights, guestCount: b.guest_count, rate, totalLevy: levyAmount,
          checkIn, checkOut,
        });
        if (included) {
          await this.dataSource.transaction(async (manager) => {
            await manager.save(
              manager.create(FolioItem, {
                booking_id: b.id,
                property_id: propertyId,
                category: FolioCategory.OTHER,
                description: settings.levy_name || 'Tourism Levy',
                amount: levyAmount,
                quantity: 1,
                total: levyAmount,
                is_credit: false,
                posted_by: 'system',
                notes: `tourism_levy:${record?.id ?? ''}`,
              }),
            );
          });
        }
        (b as any).tourism_levy = levyAmount;
        (b as any).tourism_levy_included = included;
      } catch (e) {
        this.logger.warn(`Tourism levy failed for booking ${b.id}: ${e}`);
      }
    }
  }

  // -- Helpers --------------------------------------------------------------

  private formatBookingForGuest(booking: Booking) {
    return {
      id: booking.id,
      referenceNumber: booking.reference_number,
      status: booking.status,
      holdExpiresAt: holdExpiryOf(booking),
      depositAmount: Number(booking.deposit_amount) || 0,
      checkIn: booking.check_in,
      checkOut: booking.check_out,
      nights: booking.nights,
      guestCount: booking.guest_count,
      totalPrice: Number(booking.total_price),
      nightlyRate: Number(booking.nightly_rate),
      currency: booking.currency,
      specialRequests: booking.special_requests,
      bookedAt: booking.booked_at,
      guest: {
        firstName: booking.guest.first_name,
        lastName: booking.guest.last_name,
        email: booking.guest.email,
        phone: booking.guest.phone,
      },
      room: {
        name: booking.room?.room_type?.name,
        number: booking.room?.name,
      },
      property: {
        name: booking.property?.name,
        slug: booking.property?.slug,
        coverImage: booking.property?.cover_image_url ?? null,
        logoUrl: booking.property?.logo_url ?? null,
        address: booking.property?.address_line1,
        city: booking.property?.city,
        phone: booking.property?.phone,
        checkInTime: booking.property?.check_in_time,
        checkOutTime: booking.property?.check_out_time,
      },
      onlineCheckIn: {
        completed: booking.online_check_in_completed,
        completedAt: booking.online_check_in_at,
        expectedArrivalTime: booking.expected_arrival_time,
        vehicleRegistration: booking.vehicle_registration,
        numVehicles: booking.num_vehicles,
        dietaryRequirements: booking.dietary_requirements,
      },
      canCheckInOnline:
        booking.status === BookingStatus.CONFIRMED &&
        !booking.online_check_in_completed,
      canModify:
        (booking.status === BookingStatus.PENDING ||
          booking.status === BookingStatus.CONFIRMED) &&
        Math.ceil(
          (new Date(booking.check_in).getTime() - Date.now()) / 86_400_000,
        ) >= 2,
      canCancel:
        booking.status === BookingStatus.PENDING ||
        booking.status === BookingStatus.CONFIRMED,
      group: null as any,
    };
  }

  private emitModifiedEvent(
    booking: Booking,
    snapshot: Record<string, any>,
  ) {
    const changes: Record<string, { old: any; new: any }> = {};
    for (const key of Object.keys(snapshot)) {
      const oldVal = snapshot[key];
      const newVal = (booking as any)[key];
      if (String(oldVal ?? '') !== String(newVal ?? '')) {
        changes[key] = { old: oldVal, new: newVal };
      }
    }
    if (Object.keys(changes).length > 0) {
      this.eventEmitter.emit(
        BOOKING_EVENTS.MODIFIED,
        new BookingModifiedEvent(booking.id, changes, booking.property_id),
      );
    }
  }

  /**
   * Match guests per property on email (case-insensitive). Phone is never used
   * on its own. An unauthenticated (public) request never mutates an existing
   * guest's PII; a different email always creates a new guest. Staff requests
   * may only fill in blank fields, never overwrite existing values.
   */
  private async findOrCreateGuest(
    manager: any,
    propertyId: string,
    guestDto: { firstName: string; lastName: string; email?: string; phone?: string; country?: string; idNumber?: string },
    opts: { isPublic?: boolean } = {},
  ): Promise<Guest & { isReturning?: boolean }> {
    const email = guestDto.email?.trim();
    let existing: Guest | null = null;

    if (email) {
      const lower = email.toLowerCase();
      existing = await manager.findOne(Guest, {
        where: {
          property_id: propertyId,
          email: Raw((alias) => `LOWER(${alias}) = :lowerEmail`, { lowerEmail: lower }),
        },
      });
    } else if (!opts.isPublic && guestDto.phone) {
      // Staff walk-in without email: phone is only a hint, so it must agree with the surname.
      existing = await manager.findOne(Guest, {
        where: {
          property_id: propertyId,
          phone: guestDto.phone,
          last_name: Raw((alias) => `LOWER(${alias}) = :lowerLast`, {
            lowerLast: (guestDto.lastName || '').trim().toLowerCase(),
          }),
        },
      });
    }

    if (existing) {
      if (!opts.isPublic) {
        let dirty = false;
        if (guestDto.phone && !existing.phone) { existing.phone = guestDto.phone; dirty = true; }
        if (guestDto.country && !existing.country) { existing.country = guestDto.country; dirty = true; }
        if (guestDto.idNumber && !existing.id_number) { existing.id_number = guestDto.idNumber; dirty = true; }
        if (dirty) await manager.save(existing);
      }
      (existing as any).isReturning = existing.total_stays > 0;
      return existing as Guest & { isReturning?: boolean };
    }

    const guest = manager.create(Guest, {
      property_id: propertyId,
      first_name: guestDto.firstName,
      last_name: guestDto.lastName,
      email: email || undefined,
      phone: guestDto.phone,
      country: guestDto.country,
      id_number: opts.isPublic ? undefined : guestDto.idNumber,
    });
    const saved = await manager.save(guest);
    (saved as any).isReturning = false;
    return saved;
  }

  async updateGuestStatsOnCheckout(bookingId: string): Promise<void> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId },
      relations: ['guest'],
    });
    if (!booking?.guest) return;

    const guest = booking.guest;
    guest.total_stays = (guest.total_stays || 0) + 1;
    guest.total_revenue = Number(guest.total_revenue || 0) + Number(booking.total_price);
    guest.last_stay_date = booking.check_out;
    await this.guestsRepo.save(guest);
  }

  private async findBestAvailableRoom(
    propertyId: string,
    roomTypeId: string,
    checkIn: string,
    checkOut: string,
    excludeRoomIds?: Set<string>,
  ): Promise<Room> {
    const rooms = await this.roomsRepo.find({
      where: { property_id: propertyId, room_type_id: roomTypeId, is_active: true },
    });
    for (const room of rooms) {
      if (excludeRoomIds?.has(room.id)) continue;

      const blocked = await this.availabilityRepo
        .createQueryBuilder('a')
        .where('a.room_id = :roomId', { roomId: room.id })
        .andWhere('a.date >= :start AND a.date < :end', {
          start: checkIn,
          end: checkOut,
        })
        .andWhere('a.status != :avail', { avail: AvailabilityStatus.AVAILABLE })
        .getCount();
      if (blocked === 0) return room;
    }
    throw new ConflictException(`No rooms of type ${roomTypeId} available for the selected dates`);
  }

  /** Prices a stay for one room type, applying the same rules as search. */
  private async priceStay(
    roomTypeId: string,
    propertyId: string,
    checkIn: string,
    nights: number,
    guestCount: number,
    ratePlanModifierPercent = 0,
  ): Promise<number> {
    const nightDates = this.dateRange(checkIn, this.addDays(checkIn, nights));
    let total = 0;
    for (let i = 0; i < nightDates.length; i++) {
      let base = await this.inventoryService.getEffectivePrice(roomTypeId, propertyId, nightDates[i]);
      const { price: derived } = await this.inventoryService.getDerivedPrice(roomTypeId, base, guestCount);
      base = derived;
      const { price } = await this.pricingService.calculatePrice(
        propertyId, roomTypeId, base, checkIn, i, nights, 0,
      );
      total += Number(price);
    }
    if (ratePlanModifierPercent) total = total * (1 + ratePlanModifierPercent / 100);
    return this.round2(total);
  }

  /**
   * Locks availability rows for the stay. Rows beyond the pre-materialised
   * horizon are created lazily (status available) so search and booking agree;
   * the GiST constraint on bookings remains the source of truth.
   */
  private async lockAvailability(
    manager: any,
    roomId: string,
    nightDates: string[],
  ): Promise<RoomAvailability[]> {
    const select = `SELECT * FROM room_availability
       WHERE room_id = $1 AND date >= $2 AND date < $3
       ORDER BY date
       FOR UPDATE`;
    const from = nightDates[0];
    const to = this.addDays(nightDates[nightDates.length - 1], 1);
    let rows: RoomAvailability[] = (await manager.query(select, [roomId, from, to])) ?? [];
    const have = new Set(rows.map((r) => this.normalizeDate(r.date)));
    const missing = nightDates.filter((d) => !have.has(d));
    if (missing.length) {
      await manager.query(
        `INSERT INTO room_availability (room_id, date, status)
         SELECT $1, d::date, 'available' FROM unnest($2::text[]) AS d
         ON CONFLICT (room_id, date) DO NOTHING`,
        [roomId, missing],
      );
      rows = (await manager.query(select, [roomId, from, to])) ?? [];
    }
    return rows;
  }

  private packageUnitPrice(pkg: Package, nights: number, guestCount: number): number {
    const price = Number(pkg.price);
    switch (pkg.pricing_type) {
      case PackagePricingType.PER_NIGHT:
        return price * nights;
      case PackagePricingType.PER_GUEST:
        return price * guestCount;
      case PackagePricingType.PER_GUEST_PER_NIGHT:
        return price * guestCount * nights;
      case PackagePricingType.FIXED:
      default:
        return price;
    }
  }

  private sumDeposits(bookings: Booking[]): number {
    const active = bookings.filter((b) => b.status !== BookingStatus.CANCELLED);
    return active.reduce((cents, b) => cents + Math.round(Number(b.deposit_amount || 0) * 100), 0) / 100;
  }

  private round2(n: number): number {
    return Math.round(n * 100) / 100;
  }

  /**
   * Today's date (YYYY-MM-DD) in the property's timezone (B24). Falls back to
   * Africa/Johannesburg when the property has none or it is not a valid IANA zone.
   */
  private todayLocal(timezone?: string | null): string {
    const fallback = 'Africa/Johannesburg';
    try {
      return new Date().toLocaleDateString('en-CA', { timeZone: timezone || fallback });
    } catch {
      return new Date().toLocaleDateString('en-CA', { timeZone: fallback });
    }
  }

  private addDays(date: string, days: number): string {
    const d = new Date(this.normalizeDate(date) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  private calcNights(checkIn: string, checkOut: string): number {
    const ms =
      new Date(checkOut).getTime() - new Date(checkIn).getTime();
    return Math.round(ms / 86_400_000);
  }

  private normalizeDate(d: string | Date): string {
    if (d instanceof Date) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    if (typeof d === 'string' && d.length > 10) return d.slice(0, 10);
    return d;
  }

  private dateRange(start: string, end: string): string[] {
    const dates: string[] = [];
    const d = new Date(this.normalizeDate(start) + 'T00:00:00Z');
    const last = new Date(this.normalizeDate(end) + 'T00:00:00Z');
    while (d < last) {
      dates.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return dates;
  }
}
