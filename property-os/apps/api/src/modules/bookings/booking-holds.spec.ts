import { BookingSource, BookingStatus } from './entities/booking.entity';
import {
  autoCancelReason,
  holdExpiryOf,
  isAutoCancelled,
} from './booking-holds';

const booking = (over = {}) => ({
  status: BookingStatus.PENDING,
  source: BookingSource.DIRECT,
  booked_at: new Date('2026-06-01T10:00:00Z'),
  hold_expires_at: null,
  ...over,
});

describe('booking holds', () => {
  it('uses 30 minutes until a longer hold is given', () => {
    expect(holdExpiryOf(booking())).toEqual(new Date('2026-06-01T10:30:00Z'));
    const longer = new Date('2026-06-03T10:00:00Z');
    expect(holdExpiryOf(booking({ hold_expires_at: longer }))).toEqual(longer);
  });

  it.each([
    { status: BookingStatus.CONFIRMED },
    { source: BookingSource.PHONE },
  ])('has no hold for %p', (over) =>
    expect(holdExpiryOf(booking(over))).toBeNull(),
  );

  it('recognises only its own cancellations', () => {
    const cancelled = (cancellation_reason: string | null) => ({
      status: BookingStatus.CANCELLED,
      cancellation_reason,
    });
    expect(isAutoCancelled(cancelled(autoCancelReason(null)))).toBe(true);
    expect(
      isAutoCancelled(cancelled(autoCancelReason(new Date(), 'Not/AZone'))),
    ).toBe(true);
    expect(isAutoCancelled(cancelled('Cancelled by guest'))).toBe(false);
    expect(isAutoCancelled(cancelled(null))).toBe(false);
    expect(
      isAutoCancelled({
        ...cancelled(autoCancelReason(null)),
        status: 'confirmed',
      }),
    ).toBe(false);
  });
});
