import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { runExclusive } from '../../common/locks/lock.service';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { Booking, BookingStatus, BookingSource } from './entities/booking.entity';
import { RoomAvailability } from '../inventory/entities/room-availability.entity';
import { PAYMENT_EVENTS, PaymentCompletedEvent } from '../payments/events/payment.events';
import { BOOKING_EVENTS, BookingModifiedEvent } from './events/booking.events';

@Injectable()
export class BookingsCleanupService {
  private readonly logger = new Logger(BookingsCleanupService.name);

  constructor(
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(RoomAvailability)
    private availabilityRepo: Repository<RoomAvailability>,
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
    const cutoff = new Date(Date.now() - 30 * 60 * 1000);

    const expired = await this.bookingsRepo.find({
      where: {
        status: BookingStatus.PENDING,
        source: BookingSource.DIRECT,
        booked_at: LessThan(cutoff),
      },
    });

    if (!expired.length) return;

    // Collect group IDs so we cancel all siblings in a multi-room group
    const groupIds = new Set<string>();
    for (const booking of expired) {
      if (booking.group_id) groupIds.add(booking.group_id);
    }

    // Fetch any pending group siblings not already in the expired list
    let groupSiblings: Booking[] = [];
    if (groupIds.size > 0) {
      groupSiblings = await this.bookingsRepo.find({
        where: {
          group_id: In([...groupIds]),
          status: BookingStatus.PENDING,
        },
      });
    }

    // Merge into a deduplicated set
    const allToCancel = new Map<string, Booking>();
    for (const b of [...expired, ...groupSiblings]) {
      allToCancel.set(b.id, b);
    }

    // Never cancel a booking that has money against it. The payment listener
    // below normally confirms it first, but if it is still pending (a partial
    // deposit, or a missed event) a human has to decide, not the cron.
    const paidIds = await this.bookingIdsWithCompletedPayments([...allToCancel.keys()]);
    for (const id of paidIds) allToCancel.delete(id);
    if (paidIds.size > 0) {
      this.logger.warn(
        `Skipped auto-cancel for ${paidIds.size} pending booking(s) that have completed payments`,
      );
    }
    if (allToCancel.size === 0) return;

    this.logger.log(`Auto-cancelling ${allToCancel.size} expired pending booking(s)`);

    for (const booking of allToCancel.values()) {
      booking.status = BookingStatus.CANCELLED;
      booking.cancelled_at = new Date();
      booking.cancellation_reason = 'Auto-cancelled: no payment received within 30 minutes';
      await this.bookingsRepo.save(booking);

      await this.availabilityRepo
        .createQueryBuilder()
        .update()
        .set({ status: 'available' as any, booking_id: null as any })
        .where('booking_id = :id', { id: booking.id })
        .execute();
    }
  }

  /**
   * A booking that needs a deposit is created PENDING. When a payment for it
   * completes (PayFast ITN, manual, or the folio), confirm it once completed
   * payments cover the deposit. For a multi-room group, the payments and
   * deposits of the whole group are summed. Without this, a paid booking stayed
   * PENDING and the cron above cancelled it after 30 minutes.
   */
  @OnEvent(PAYMENT_EVENTS.COMPLETED)
  async confirmOnPayment(event: PaymentCompletedEvent): Promise<void> {
    try {
      const booking = await this.bookingsRepo.findOne({ where: { id: event.bookingId } });
      if (!booking || booking.status !== BookingStatus.PENDING) return;

      const group = booking.group_id
        ? await this.bookingsRepo.find({ where: { group_id: booking.group_id } })
        : [booking];
      const pending = group.filter((b) => b.status === BookingStatus.PENDING);
      const ids = group.map((b) => b.id);

      const [{ paid_cents }] = await this.bookingsRepo.manager.query(
        `SELECT COALESCE(SUM(ROUND(amount * 100)), 0)::bigint AS paid_cents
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

  private async bookingIdsWithCompletedPayments(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows: { booking_id: string }[] = await this.bookingsRepo.manager.query(
      `SELECT DISTINCT booking_id FROM payments WHERE booking_id = ANY($1) AND status = 'completed'`,
      [ids],
    );
    return new Set(rows.map((r) => r.booking_id));
  }
}
