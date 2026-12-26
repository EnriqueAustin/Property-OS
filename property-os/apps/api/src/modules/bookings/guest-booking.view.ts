import { Booking } from './entities/booking.entity';

const GUEST_VISIBLE = [
  'id',
  'reference_number',
  'group_id',
  'group_index',
  'status',
  'check_in',
  'check_out',
  'nights',
  'guest_count',
  'nightly_rate',
  'total_price',
  'currency',
  'deposit_amount',
  'balance_due_date',
  'discount_amount',
  'promo_code',
  'special_requests',
  'booked_at',
  'cancelled_at',
] as const satisfies readonly (keyof Booking)[];

export type GuestBookingView = Pick<Booking, (typeof GUEST_VISIBLE)[number]> & {
  room: { name?: string; room_type: { name?: string } };
};

/**
 * What a guest may see of a booking row. Staff notes stay out, and so does the
 * stored guest record: a public booking made with someone else's email address
 * is linked to that person's existing profile.
 */
export function toGuestBooking(booking: Booking): GuestBookingView {
  const visible = Object.fromEntries(
    GUEST_VISIBLE.map((field) => [field, booking[field]]),
  );
  return {
    ...(visible as Pick<Booking, (typeof GUEST_VISIBLE)[number]>),
    room: {
      name: booking.room?.name,
      room_type: { name: booking.room?.room_type?.name },
    },
  };
}
