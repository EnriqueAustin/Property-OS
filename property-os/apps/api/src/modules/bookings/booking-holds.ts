import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { DEFAULT_TIMEZONE, todayIn } from '../../common/dates';
import {
  Booking,
  BookingSource,
  BookingStatus,
} from './entities/booking.entity';
import { BookingModifiedEvent } from './events/booking.events';

export const DEFAULT_HOLD_MINUTES = 30;

/** Marks a cancellation made by the hold timer, the only kind a late payment may undo. */
const AUTO_CANCEL_PREFIX = 'Auto-cancelled:';

type HoldFields = Pick<
  Booking,
  'status' | 'source' | 'booked_at' | 'hold_expires_at'
>;

/** When the room is released if nothing is paid, or null when no timer applies. */
export function holdExpiryOf(booking: HoldFields): Date | null {
  if (
    booking.status !== BookingStatus.PENDING ||
    booking.source !== BookingSource.DIRECT
  )
    return null;
  if (booking.hold_expires_at) return new Date(booking.hold_expires_at);
  if (!booking.booked_at) return null;
  return new Date(
    new Date(booking.booked_at).getTime() + DEFAULT_HOLD_MINUTES * 60_000,
  );
}

export function isAutoCancelled(
  booking:
    | { status: string; cancellation_reason?: string | null }
    | null
    | undefined,
): boolean {
  return (
    booking?.status === BookingStatus.CANCELLED &&
    !!booking.cancellation_reason?.startsWith(AUTO_CANCEL_PREFIX)
  );
}

export function autoCancelReason(
  holdExpiresAt: Date | null,
  timezone?: string | null,
): string {
  if (!holdExpiresAt) {
    return `${AUTO_CANCEL_PREFIX} no payment received within ${DEFAULT_HOLD_MINUTES} minutes`;
  }
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-ZA', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone,
    }).format(holdExpiresAt);
  let deadline: string;
  try {
    deadline = format(timezone || DEFAULT_TIMEZONE);
  } catch {
    deadline = format(DEFAULT_TIMEZONE);
  }
  return `${AUTO_CANCEL_PREFIX} no payment received by ${deadline}`;
}

interface LockedBooking {
  id: string;
  room_id: string;
  room_name: string;
  status: BookingStatus;
  cancellation_reason: string | null;
  check_in: string;
  check_out: string;
  timezone: string | null;
}

/**
 * Takes the rooms back for a booking (and its group) whose hold ran out, leaving
 * it pending. Run it in the same transaction as the payment: either both happen
 * or neither. Returns the ids brought back; throws 409 when a room has gone.
 */
export async function reinstateAutoCancelled(
  manager: EntityManager,
  bookingId: string,
): Promise<string[]> {
  const rows: LockedBooking[] = await manager.query(
    `SELECT b.id, b.room_id, r.name AS room_name, b.status, b.cancellation_reason,
            b.check_in::text AS check_in, b.check_out::text AS check_out, p.timezone
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       JOIN properties p ON p.id = b.property_id
      WHERE b.id = $1 OR b.group_id = (SELECT group_id FROM bookings WHERE id = $1)
      ORDER BY b.id
        FOR UPDATE OF b`,
    [bookingId],
  );
  if (!isAutoCancelled(rows.find((r) => r.id === bookingId))) return [];

  const lapsed = rows.filter((r) => isAutoCancelled(r));
  for (const booking of lapsed) {
    if (booking.check_out <= todayIn(booking.timezone)) throw roomGone(booking);
    await takeRoomBack(manager, booking);
  }
  return lapsed.map((b) => b.id);
}

export const reinstatedEvent = (bookingId: string, propertyId: string) =>
  new BookingModifiedEvent(
    bookingId,
    { status: { old: BookingStatus.CANCELLED, new: BookingStatus.PENDING } },
    propertyId,
  );

async function takeRoomBack(
  manager: EntityManager,
  booking: LockedBooking,
): Promise<void> {
  const stay = [booking.room_id, booking.check_in, booking.check_out];
  await manager.query(
    `INSERT INTO room_availability (room_id, date, status)
     SELECT $1::uuid, d::date, 'available'
       FROM generate_series($2::date, $3::date - 1, interval '1 day') AS d
     ON CONFLICT (room_id, date) DO NOTHING`,
    stay,
  );
  const nights: { status: string }[] = await manager.query(
    `SELECT status FROM room_availability
      WHERE room_id = $1 AND date >= $2 AND date < $3 ORDER BY date FOR UPDATE`,
    stay,
  );
  if (nights.some((n) => n.status !== 'available')) throw roomGone(booking);

  try {
    await manager.query(
      `UPDATE bookings
          SET status = 'pending', cancelled_at = NULL, cancellation_reason = NULL, updated_at = NOW()
        WHERE id = $1`,
      [booking.id],
    );
  } catch (err) {
    const code = (err as { driverError?: { code?: string } }).driverError?.code;
    if (code === '23P01') throw roomGone(booking);
    throw err;
  }
  await manager.query(
    `UPDATE room_availability SET status = 'booked', booking_id = $4, updated_at = NOW()
      WHERE room_id = $1 AND date >= $2 AND date < $3`,
    [...stay, booking.id],
  );
}

function roomGone(booking: LockedBooking): ConflictException {
  return new ConflictException({
    code: 'HOLD_LAPSED_ROOM_GONE',
    message:
      `This booking was cancelled when its hold ran out, and ${booking.room_name} is no longer ` +
      `available from ${booking.check_in} to ${booking.check_out}. The payment has not been marked as received. ` +
      `Refund the guest, or make a new booking and record the payment there.`,
  });
}
