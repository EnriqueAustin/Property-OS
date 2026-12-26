import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { runExclusive } from '../../common/locks/lock.service';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, LessThanOrEqual, Repository } from 'typeorm';
import { Booking, BookingStatus, BookingSource } from './entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import {
  PAYMENT_EVENTS,
  PaymentCompletedEvent,
  PaymentUnplacedEvent,
} from '../payments/events/payment.events';
import { BOOKING_EVENTS, BookingCancelledEvent, BookingModifiedEvent } from './events/booking.events';
import {
  DEFAULT_HOLD_MINUTES,
  autoCancelReason,
  isAutoCancelled,
  reinstateAutoCancelled,
  reinstatedEvent,
} from './booking-holds';

@Injectable()
export class BookingsCleanupService {
  private readonly logger = new Logger(BookingsCleanupService.name);

  constructor(
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    private eventEmitter: EventEmitter2,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async cancelExpiredPendingBookings() {
    // Distributed lock so only one instance runs this tick (audit P1).
    await runExclusive('cron:bookings-cleanup', 4 * 60 * 1000, () =>
      this.cancelExpiredPendingBookingsImpl(),
    );
  }

  private async cancelExpiredPendingBookingsImpl() {
    const now = new Date();
    const defaultCutoff = new Date(now.getTime() - DEFAULT_HOLD_MINUTES * 60_000);
    const unpaid = { status: BookingStatus.PENDING, source: BookingSource.DIRECT };
    const expired = await this.bookingsRepo.find({
      where: [
        { ...unpaid, hold_expires_at: LessThanOrEqual(now) },
        { ...unpaid, hold_expires_at: IsNull(), booked_at: LessThan(defaultCutoff) },
      ],
    });

    const units = new Map<string, Booking>();
    for (const booking of expired) units.set(booking.group_id ?? booking.id, booking);

    for (const booking of units.values()) {
      try {
        await this.releaseLapsedHold(booking);
      } catch (err) {
        this.logger.error(`Failed to release lapsed hold on booking ${booking.id}`, err as Error);
      }
    }
  }

  /**
   * Cancels one unpaid booking, or its whole multi-room group. The rows are locked
   * and checked again first: the guest may have chosen EFT or paid since the scan.
   */
  private async releaseLapsedHold(found: Booking): Promise<void> {
    const released = await this.bookingsRepo.manager.transaction(async (manager) => {
      const rows: Booking[] = await manager.find(Booking, {
        where: found.group_id ? { group_id: found.group_id } : { id: found.id },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const now = new Date();
      const pending = rows.filter((b) => b.status === BookingStatus.PENDING);
      if (!pending.length || pending.some((b) => b.hold_expires_at && b.hold_expires_at > now)) return null;

      // Money against any room of the group means a person has to decide, not the timer.
      const paid: unknown[] = await manager.query(
        `SELECT 1 FROM payments WHERE booking_id = ANY($1) AND status = 'completed' LIMIT 1`,
        [rows.map((b) => b.id)],
      );
      if (paid.length) return 'paid' as const;

      const property = await manager.findOne(Property, { where: { id: found.property_id } });
      const text = autoCancelReason(pending[0].hold_expires_at, property?.timezone);
      const ids = pending.map((b) => b.id);
      await manager.update(Booking, ids, {
        status: BookingStatus.CANCELLED,
        cancelled_at: now,
        cancellation_reason: text,
      });
      await manager.query(
        `UPDATE room_availability SET status = 'available', booking_id = NULL, updated_at = NOW()
          WHERE booking_id = ANY($1)`,
        [ids],
      );
      return { text, ids };
    });
    if (!released) return;
    if (released === 'paid') {
      // Covers a confirmation that was lost, for example to a restart just after the payment.
      await this.confirmOnPayment({ bookingId: found.id } as PaymentCompletedEvent);
      return;
    }

    this.logger.log(`Released ${released.ids.length} unpaid booking(s) after the hold ran out`);
    for (const id of released.ids) {
      this.eventEmitter.emit(
        BOOKING_EVENTS.CANCELLED,
        new BookingCancelledEvent(id, released.text, found.property_id),
      );
    }
  }

  /**
   * A booking that needs a deposit is created PENDING. When a payment for it
   * completes (PayFast ITN, manual, or the folio), confirm it once completed
   * payments cover the deposit. For a multi-room group, the payments and
   * deposits of the whole group are summed. Without this, a paid booking stayed
   * PENDING and the cron above would cancel it.
   */
  @OnEvent(PAYMENT_EVENTS.COMPLETED)
  async confirmOnPayment(event: PaymentCompletedEvent): Promise<void> {
    try {
      let booking = await this.bookingsRepo.findOne({ where: { id: event.bookingId } });
      if (booking && isAutoCancelled(booking)) booking = await this.reinstateForPayment(booking, event);
      if (!booking || booking.status !== BookingStatus.PENDING) return;

      const group = booking.group_id
        ? (await this.bookingsRepo.find({ where: { group_id: booking.group_id } })).filter(
            (b) => b.status !== BookingStatus.CANCELLED,
          )
        : [booking];
      const pending = group.filter((b) => b.status === BookingStatus.PENDING);
      const ids = group.map((b) => b.id);

      const [{ paid_cents }] = await this.bookingsRepo.manager.query(
        `SELECT COALESCE(SUM(ROUND(amount * 100) * CASE WHEN payment_type = 'refund' THEN -1 ELSE 1 END), 0)::bigint AS paid_cents
           FROM payments WHERE booking_id = ANY($1) AND status = 'completed'`,
        [ids],
      );
      const requiredCents = group.reduce(
        (sum, b) => sum + Math.round(Number(b.deposit_amount || 0) * 100),
        0,
      );
      if (Number(paid_cents) <= 0 || Number(paid_cents) < requiredCents) {
        this.logger.log(
          `Booking ${booking.id}: paid ${paid_cents}c of ${requiredCents}c deposit, staying pending`,
        );
        return;
      }

      for (const b of pending) {
        const res = await this.bookingsRepo
          .createQueryBuilder()
          .update(Booking)
          .set({ status: BookingStatus.CONFIRMED })
          .where('id = :id AND status = :pending', { id: b.id, pending: BookingStatus.PENDING })
          .execute();
        if (res.affected) {
          this.eventEmitter.emit(
            BOOKING_EVENTS.MODIFIED,
            new BookingModifiedEvent(
              b.id,
              { status: { old: BookingStatus.PENDING, new: BookingStatus.CONFIRMED } },
              b.property_id,
            ),
          );
        }
      }
      this.logger.log(`Confirmed ${pending.length} booking(s) after deposit payment`);
    } catch (err) {
      this.logger.error(`Failed to confirm booking ${event.bookingId} after payment`, err as any);
    }
  }

  /** Card and front-desk payments are already recorded when they reach us, so a lost room is reported, not refused. */
  private async reinstateForPayment(
    booking: Booking,
    event: PaymentCompletedEvent,
  ): Promise<Booking | null> {
    try {
      const ids = await this.bookingsRepo.manager.transaction((manager) =>
        reinstateAutoCancelled(manager, booking.id),
      );
      this.logger.log(`Reinstated ${ids.length} booking(s) after a late payment`);
      for (const id of ids) this.eventEmitter.emit(BOOKING_EVENTS.MODIFIED, reinstatedEvent(id, booking.property_id));
      return this.bookingsRepo.findOne({ where: { id: booking.id } });
    } catch (err) {
      if (!(err instanceof ConflictException)) throw err;
      this.logger.warn(`Late payment for booking ${booking.id}, but the room has gone`);
      this.eventEmitter.emit(
        PAYMENT_EVENTS.UNPLACED,
        new PaymentUnplacedEvent(booking.property_id, booking.id, booking.reference_number, event.amount, event.method),
      );
      return null;
    }
  }
}
