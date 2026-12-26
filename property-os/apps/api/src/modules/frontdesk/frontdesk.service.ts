import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { FolioItem, FolioCategory } from './entities/folio-item.entity';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { AddFolioItemDto, MoveBookingDto } from './dto/folio.dto';
import { AuditService } from '../audit/audit.service';
import { BOOKING_EVENTS, BookingModifiedEvent } from '../bookings/events/booking.events';
import { Payment, PaymentProvider, PaymentStatus, PaymentType } from '../payments/entities/payment.entity';
import { PAYMENT_EVENTS, PaymentCompletedEvent, PaymentRefundedEvent } from '../payments/events/payment.events';
import { Refund, RefundReason, RefundStatus } from '../payments/entities/refund.entity';
import { computeLedger, computeLedgers } from '../payments/utils/ledger';
import { fromCents, toCents } from '../payments/utils/money';
import { todayInTz } from '../payments/utils/dates';
import { withMaskedBookingGuest } from '../guests/pii-mask.util';
import { InventoryService } from '../inventory/inventory.service';
import { PricingService } from '../pricing/pricing.service';

/** Folio lines that mirror a `payments` row (never summed into the balance, see utils/ledger.ts). */
const PAYMENT_LINE_CATEGORIES = [FolioCategory.PAYMENT, FolioCategory.DEPOSIT, FolioCategory.REFUND];
const CREDIT_CATEGORIES = [...PAYMENT_LINE_CATEGORIES, FolioCategory.DISCOUNT];

export interface FrontdeskActor {
  userId?: string;
  email?: string;
  role?: string;
}

/**
 * LEDGER DESIGN (UAT H4): the `payments` table is the only cash ledger. The folio holds
 * charges and discounts; folio payment/deposit/refund lines are display mirrors that create a
 * `payments` row (folio_items.payment_id). Balance everywhere (front desk board, folio,
 * payment summary, invoice) = room total + folio charges - discounts - payments.
 */
@Injectable()
export class FrontdeskService {
  constructor(
    @InjectRepository(FolioItem)
    private folioRepo: Repository<FolioItem>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    private dataSource: DataSource,
    private audit: AuditService,
    private eventEmitter: EventEmitter2,
    private inventoryService: InventoryService,
    private pricingService: PricingService,
  ) {}

  private async propertyToday(propertyId: string): Promise<string> {
    const rows = await this.dataSource.query(`SELECT timezone FROM properties WHERE id = $1`, [propertyId]);
    return todayInTz(rows?.[0]?.timezone);
  }

  async getTodayBoard(propertyId: string) {
    const today = await this.propertyToday(propertyId);
    const relations = ['guest', 'room', 'room.room_type'];

    const [arrivals, departures, inHouse] = await Promise.all([
      this.bookingsRepo.find({
        where: { property_id: propertyId, check_in: today, status: BookingStatus.CONFIRMED },
        relations,
        order: { created_at: 'ASC' },
      }),
      this.bookingsRepo.find({
        where: { property_id: propertyId, check_out: today, status: BookingStatus.CHECKED_IN },
        relations,
        order: { created_at: 'ASC' },
      }),
      this.bookingsRepo.find({
        where: { property_id: propertyId, status: BookingStatus.CHECKED_IN },
        relations,
        order: { check_out: 'ASC' },
      }),
    ]);

    const overdue = inHouse.filter((b) => b.check_out < today);

    const unique = new Map<string, Booking>();
    [...arrivals, ...departures, ...inHouse].forEach((b) => unique.set(b.id, b));
    const ledgers = await computeLedgers(this.dataSource, propertyId, [...unique.values()]);

    const dayDiff = (a: string, b: string) =>
      Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

    const mapBooking = (b: Booking) => ({
      id: b.id,
      referenceNumber: b.reference_number,
      guestName: b.guest ? `${b.guest.first_name} ${b.guest.last_name}` : 'Unknown',
      guestPhone: b.guest?.phone,
      room: b.room?.name,
      roomId: b.room_id,
      roomType: b.room?.room_type?.name,
      checkIn: b.check_in,
      checkOut: b.check_out,
      nights: b.nights,
      guestCount: b.guest_count,
      totalPrice: Number(b.total_price),
      currency: b.currency,
      status: b.status,
      expectedArrivalTime: b.expected_arrival_time,
      onlineCheckInCompleted: b.online_check_in_completed,
      specialRequests: b.special_requests,
      balance: fromCents(ledgers[b.id]?.balanceCents ?? 0),
      isOverdue: b.status === BookingStatus.CHECKED_IN && b.check_out < today,
      overdueDays:
        b.status === BookingStatus.CHECKED_IN && b.check_out < today ? dayDiff(today, b.check_out) : 0,
    });

    return {
      date: today,
      arrivals: arrivals.map(mapBooking),
      departures: departures.map(mapBooking),
      overdueDepartures: overdue.map(mapBooking),
      inHouse: inHouse.map(mapBooking),
      summary: {
        arrivalsCount: arrivals.length,
        departuresCount: departures.length,
        overdueCount: overdue.length,
        inHouseCount: inHouse.length,
      },
    };
  }

  // --- Folio ---

  async getBookingFolio(bookingId: string, propertyId: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const items = await this.folioRepo.find({
      where: { booking_id: bookingId, property_id: propertyId },
      order: { created_at: 'ASC' },
    });

    const ledger = await computeLedger(this.dataSource, propertyId, booking);
    const chargesCents = ledger.roomCents + ledger.extraChargeCents;
    const creditsCents = ledger.discountCents + ledger.paidCents - ledger.refundedCents;

    return {
      items,
      summary: {
        totalCharges: fromCents(chargesCents),
        totalCredits: fromCents(creditsCents),
        totalDiscounts: fromCents(ledger.discountCents),
        totalPaid: fromCents(ledger.paidCents - ledger.refundedCents),
        balance: fromCents(ledger.balanceCents),
      },
    };
  }

  async addFolioItem(propertyId: string, dto: AddFolioItemDto, postedBy?: string, actor?: FrontdeskActor) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: dto.bookingId, property_id: propertyId },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const quantity = dto.quantity ?? 1;
    const unitCents = toCents(dto.amount);
    if (!Number.isFinite(Number(dto.amount)) || unitCents <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }
    if (dto.category === FolioCategory.ROOM_CHARGE) {
      throw new BadRequestException('Room charges are posted automatically from the booking');
    }
    const totalCents = unitCents * quantity;
    const isCredit = CREDIT_CATEGORIES.includes(dto.category);
    const isPaymentLine = PAYMENT_LINE_CATEGORIES.includes(dto.category);

    let paymentCompleted: PaymentCompletedEvent | null = null;
    let refundRecorded: PaymentRefundedEvent | null = null;

    const saved = await this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT id FROM bookings WHERE id = $1 FOR UPDATE`, [booking.id]);

      let paymentId: string | null = null;
      if (isCredit) {
        const ledger = await computeLedger(manager, propertyId, booking);
        if (dto.category === FolioCategory.REFUND) {
          const refundable = ledger.paidCents - ledger.refundedCents;
          if (totalCents > refundable) {
            throw new BadRequestException(
              `Refund exceeds the amount paid (${fromCents(Math.max(refundable, 0)).toFixed(2)} refundable)`,
            );
          }
        } else if (dto.category === FolioCategory.DISCOUNT) {
          if (totalCents > ledger.totalCents) {
            throw new BadRequestException('Discount exceeds the total charges on the booking');
          }
        } else if (totalCents > ledger.balanceCents && !dto.allowOverpayment) {
          throw new BadRequestException({
            code: 'PAYMENT_EXCEEDS_BALANCE',
            message: `Payment of ${fromCents(totalCents).toFixed(2)} exceeds the outstanding balance of ${fromCents(Math.max(ledger.balanceCents, 0)).toFixed(2)}. Set allowOverpayment to record it anyway.`,
            balance: fromCents(ledger.balanceCents),
          });
        }
      }

      if (isPaymentLine) {
        const provider = dto.provider ?? PaymentProvider.CASH;
        const payment = manager.create(Payment, {
          booking_id: booking.id,
          property_id: propertyId,
          amount: fromCents(totalCents),
          currency: booking.currency,
          payment_type:
            dto.category === FolioCategory.DEPOSIT
              ? PaymentType.DEPOSIT
              : dto.category === FolioCategory.REFUND
                ? PaymentType.REFUND
                : PaymentType.BALANCE,
          status: PaymentStatus.COMPLETED,
          provider,
          paid_at: new Date(),
          eft_confirmed_by: actor?.userId,
          notes: `Front desk folio: ${dto.description}`,
        });
        const savedPayment = await manager.save(Payment, payment);
        paymentId = savedPayment.id;
        if (dto.category === FolioCategory.REFUND) {
          refundRecorded = await this.recordFolioRefund(manager, propertyId, booking, totalCents, dto, actor, savedPayment.id);
        } else {
          paymentCompleted = new PaymentCompletedEvent(booking.id, fromCents(totalCents), provider);
        }
      }

      const item = manager.create(FolioItem, {
        booking_id: dto.bookingId,
        property_id: propertyId,
        category: dto.category,
        description: dto.description,
        amount: fromCents(unitCents),
        quantity,
        total: fromCents(totalCents),
        is_credit: isCredit,
        posted_by: postedBy ?? (null as any),
        notes: dto.notes ?? (null as any),
        payment_id: paymentId,
      });
      return manager.save(FolioItem, item);
    });

    if (paymentCompleted) this.eventEmitter.emit(PAYMENT_EVENTS.COMPLETED, paymentCompleted);
    if (refundRecorded) this.eventEmitter.emit(PAYMENT_EVENTS.REFUNDED, refundRecorded);
    return saved;
  }

  /**
   * A folio refund is cash already handed back at the desk, so it is recorded in
   * the `refunds` table as a completed refund (same shape as the refunds flow:
   * refund row + completed refund payment) against the latest completed payment
   * (B15). Returns the event to emit after commit.
   */
  private async recordFolioRefund(
    manager: EntityManager,
    propertyId: string,
    booking: Booking,
    totalCents: number,
    dto: AddFolioItemDto,
    actor: FrontdeskActor | undefined,
    refundPaymentId: string,
  ): Promise<PaymentRefundedEvent> {
    const original: Array<{ id: string }> = await manager.query(
      `SELECT id FROM payments
        WHERE booking_id = $1 AND property_id = $2 AND status = 'completed'
          AND payment_type <> 'refund' AND id <> $3
        ORDER BY paid_at DESC NULLS LAST, created_at DESC LIMIT 1`,
      [booking.id, propertyId, refundPaymentId],
    );
    const now = new Date();
    if (original?.[0]?.id) {
      await manager.save(
        Refund,
        manager.create(Refund, {
          booking_id: booking.id,
          property_id: propertyId,
          original_payment_id: original[0].id,
          amount: fromCents(totalCents),
          currency: booking.currency,
          status: RefundStatus.COMPLETED,
          reason: RefundReason.OTHER,
          reason_details: dto.description,
          requested_by: actor?.userId ?? (null as any),
          approved_by: actor?.userId ?? (null as any),
          processed_by: actor?.userId ?? (null as any),
          approved_at: now,
          processed_at: now,
          completed_at: now,
          provider_data: { source: 'front_desk_folio', refund_payment_id: refundPaymentId },
          notes: dto.notes ?? (null as any),
        }),
      );
    }
    return new PaymentRefundedEvent(booking.id, fromCents(totalCents), RefundReason.OTHER);
  }

  /**
   * Remove a non-payment folio line (charge or discount). Payment / deposit / refund lines can
   * only be voided (see voidFolioItem).
   */
  async deleteFolioItem(itemId: string, propertyId: string, actor?: FrontdeskActor) {
    const item = await this.folioRepo.findOne({
      where: { id: itemId, property_id: propertyId },
    });
    if (!item) throw new NotFoundException('Folio item not found');
    if (PAYMENT_LINE_CATEGORIES.includes(item.category)) {
      throw new ForbiddenException(
        'Payment and deposit lines cannot be deleted. An owner or manager must void them with a reason.',
      );
    }
    await this.folioRepo.remove(item);
    await this.audit.log({
      propertyId,
      userId: actor?.userId,
      action: 'folio.item_deleted',
      entityType: 'folio_item',
      entityId: itemId,
      oldValues: { booking_id: item.booking_id, category: item.category, total: Number(item.total) },
    });
    return { deleted: true };
  }

  /** Void a payment / deposit / refund line (owner or manager only), keeping an audit trail. */
  async voidFolioItem(itemId: string, propertyId: string, reason: string, actor: FrontdeskActor) {
    if (actor.role !== 'owner' && actor.role !== 'manager') {
      throw new ForbiddenException('Only an owner or manager can void payment lines');
    }
    const item = await this.folioRepo.findOne({
      where: { id: itemId, property_id: propertyId },
    });
    if (!item) throw new NotFoundException('Folio item not found');
    if (item.voided_at) throw new BadRequestException('Folio item is already voided');

    const voided = await this.dataSource.transaction(async (manager) => {
      item.voided_at = new Date();
      item.voided_by = actor.email ?? actor.userId ?? null;
      item.void_reason = reason;
      const savedItem = await manager.save(FolioItem, item);
      if (item.payment_id) {
        await manager.update(
          Payment,
          { id: item.payment_id, property_id: propertyId },
          { status: PaymentStatus.VOIDED, notes: `Voided: ${reason}` },
        );
      }
      return savedItem;
    });

    await this.audit.log({
      propertyId,
      userId: actor.userId,
      action: 'folio.item_voided',
      entityType: 'folio_item',
      entityId: itemId,
      oldValues: {
        booking_id: item.booking_id,
        category: item.category,
        total: Number(item.total),
        payment_id: item.payment_id,
      },
      newValues: { reason },
    });
    return voided;
  }

  async autoPostRoomCharges(bookingId: string, propertyId: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['room', 'room.room_type'],
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const existing = await this.folioRepo.findOne({
      where: { booking_id: bookingId, category: FolioCategory.ROOM_CHARGE },
    });
    if (existing) return;

    const item = this.folioRepo.create({
      booking_id: bookingId,
      property_id: propertyId,
      category: FolioCategory.ROOM_CHARGE,
      description: `${booking.room?.room_type?.name || 'Room'} - ${booking.nights} night(s)`,
      amount: Number(booking.nightly_rate),
      quantity: booking.nights,
      total: Number(booking.total_price),
      is_credit: false,
      posted_by: 'system',
    });
    await this.folioRepo.save(item);
  }

  // --- Room move / room-type change ---

  /**
   * Prices the moved nights in the target room with the same engine as booking
   * search: rate periods (seasonal), occupancy derivation, pricing rules and the
   * room's nightly price_override (B18). Returns the total in cents.
   */
  private async priceNightsCents(
    propertyId: string,
    roomTypeId: string,
    roomId: string,
    fromDate: string,
    nights: number,
    booking: Booking,
  ): Promise<number> {
    let totalCents = 0;
    for (let i = 0; i < nights; i++) {
      const night = new Date(Date.parse(`${fromDate}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      let base = await this.inventoryService.getEffectivePrice(roomTypeId, propertyId, night);
      ({ price: base } = await this.inventoryService.getDerivedPrice(roomTypeId, base, booking.guest_count));
      const { price } = await this.pricingService.calculatePrice(
        propertyId, roomTypeId, base, fromDate, i, booking.nights || nights, 0, roomId,
      );
      totalCents += toCents(price);
    }
    return totalCents;
  }

  /**
   * Move a booking to another room (same or different room type). Releases the old room's
   * remaining nights, takes the new room's, and optionally posts the rate difference to the
   * folio. For an in-house guest only tonight onwards is moved. The GiST exclusion constraint
   * `prevent_double_booking` is the final guard against double-booking.
   */
  async moveBooking(propertyId: string, bookingId: string, dto: MoveBookingDto, actor: FrontdeskActor = {}) {
    const today = await this.propertyToday(propertyId);

    const result = await this.dataSource.transaction('SERIALIZABLE', async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id: bookingId, property_id: propertyId },
      });
      if (!booking) throw new NotFoundException('Booking not found');
      if (
        ![BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN].includes(booking.status)
      ) {
        throw new BadRequestException(`Cannot move a ${booking.status} booking`);
      }
      if (booking.room_id === dto.roomId) {
        throw new BadRequestException('Booking is already in that room');
      }

      const target = (
        await manager.query(
          `SELECT r.id, r.name, r.is_active, r.room_type_id, rt.name AS room_type_name,
                  rt.base_price, rt.max_occupancy
             FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id
            WHERE r.id = $1 AND r.property_id = $2`,
          [dto.roomId, propertyId],
        )
      )[0];
      if (!target) throw new NotFoundException('Target room not found in this property');
      if (target.is_active === false) throw new BadRequestException('Target room is not active');
      if (target.max_occupancy && booking.guest_count > Number(target.max_occupancy)) {
        throw new BadRequestException(
          `Target room sleeps ${target.max_occupancy}, booking has ${booking.guest_count} guests`,
        );
      }

      const current = (
        await manager.query(
          `SELECT r.name, r.room_type_id, rt.name AS room_type_name
             FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = $1`,
          [booking.room_id],
        )
      )[0];

      const fromDate = booking.check_in > today ? booking.check_in : today;
      if (fromDate >= booking.check_out) {
        throw new BadRequestException('No remaining nights to move');
      }
      const nights = Math.round((Date.parse(booking.check_out) - Date.parse(fromDate)) / 86_400_000);

      // Lock the target room's nights and make sure all of them are free.
      const rows: Array<{ date: string | Date; status: string }> = await manager.query(
        `SELECT date, status FROM room_availability
          WHERE room_id = $1 AND date >= $2 AND date < $3
          ORDER BY date FOR UPDATE`,
        [dto.roomId, fromDate, booking.check_out],
      );
      const norm = (d: string | Date) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
      const have = new Map(rows.map((r) => [norm(r.date), r.status]));
      const unavailable: string[] = [];
      for (let i = 0; i < nights; i++) {
        const d = new Date(Date.parse(fromDate) + i * 86_400_000).toISOString().slice(0, 10);
        if (have.get(d) !== 'available') unavailable.push(d);
      }
      if (unavailable.length) {
        throw new ConflictException({
          code: 'BOOK_DOUBLE_BOOKING',
          message: `Room ${target.name} is not available for the remaining nights`,
          unavailableDates: unavailable,
        });
      }

      await manager.query(
        `UPDATE room_availability
            SET status = 'available', booking_id = NULL, updated_at = NOW()
          WHERE booking_id = $1 AND date >= $2 AND date < $3`,
        [booking.id, fromDate, booking.check_out],
      );
      await manager.query(
        `UPDATE room_availability
            SET status = 'booked', booking_id = $1, updated_at = NOW()
          WHERE room_id = $2 AND date >= $3 AND date < $4`,
        [booking.id, dto.roomId, fromDate, booking.check_out],
      );

      try {
        await manager.update(Booking, { id: booking.id }, { room_id: dto.roomId });
      } catch (err: any) {
        if (err?.code === '23P01') {
          throw new ConflictException({
            code: 'BOOK_DOUBLE_BOOKING',
            message: `Room ${target.name} is already booked for part of this stay`,
          });
        }
        throw err;
      }

      // Optional re-price: difference between the old nightly rate and the engine price of the new
      // room over the moved nights (B18), posted as a folio line (the booking total is not rewritten,
      // so the ledger counts the difference exactly once).
      let adjustmentCents = 0;
      if (dto.reprice && target.room_type_id !== current?.room_type_id) {
        const newCents = await this.priceNightsCents(propertyId, target.room_type_id, dto.roomId, fromDate, nights, booking);
        adjustmentCents = newCents - toCents(booking.nightly_rate) * nights;
        if (adjustmentCents !== 0) {
          const isCredit = adjustmentCents < 0;
          const abs = Math.abs(adjustmentCents);
          await manager.save(
            FolioItem,
            manager.create(FolioItem, {
              booking_id: booking.id,
              property_id: propertyId,
              category: isCredit ? FolioCategory.DISCOUNT : FolioCategory.OTHER,
              description: `Room move adjustment: ${current?.room_type_name ?? 'room'} to ${target.room_type_name} (${nights} night(s))`,
              amount: fromCents(abs),
              quantity: 1,
              total: fromCents(abs),
              is_credit: isCredit,
              posted_by: actor.email ?? actor.userId ?? 'staff',
              notes: null as any,
            }),
          );
        }
      }

      return {
        bookingId: booking.id,
        fromRoom: current?.name,
        fromRoomId: booking.room_id,
        toRoom: target.name,
        toRoomType: target.room_type_name,
        movedFrom: fromDate,
        nights,
        adjustment: fromCents(adjustmentCents),
      };
    }).catch((err: any) => {
      // 40001 = serialization failure from a concurrent booking on the same room.
      if (err?.code === '40001') {
        throw new ConflictException({
          code: 'BOOK_DOUBLE_BOOKING',
          message: 'Room was just taken by another booking, please retry',
        });
      }
      throw err;
    });

    await this.audit.log({
      propertyId,
      userId: actor.userId,
      action: 'booking.room_moved',
      entityType: 'booking',
      entityId: bookingId,
      oldValues: { room_id: result.fromRoomId, room: result.fromRoom },
      newValues: {
        room_id: dto.roomId,
        room: result.toRoom,
        moved_from: result.movedFrom,
        reprice: !!dto.reprice,
        adjustment: result.adjustment,
      },
    });
    this.eventEmitter.emit(
      BOOKING_EVENTS.MODIFIED,
      new BookingModifiedEvent(
        bookingId,
        { room_id: { old: result.fromRoomId, new: dto.roomId } },
        propertyId,
      ),
    );

    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest', 'room', 'room.room_type'],
    });
    // Staff responses never carry the decrypted guest id_number (B4).
    return { ...result, booking: booking ? withMaskedBookingGuest(booking) : booking };
  }
}
