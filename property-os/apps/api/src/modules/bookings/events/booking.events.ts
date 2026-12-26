export const BOOKING_EVENTS = {
  CREATED: 'booking.created',
  CANCELLED: 'booking.cancelled',
  MODIFIED: 'booking.modified',
  CHECKED_IN: 'booking.checked_in',
  CHECKED_OUT: 'booking.checked_out',
} as const;

export class BookingCreatedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly propertyId?: string,
    public readonly referenceNumber?: string,
    public readonly source?: string,
    /** Fully loaded booking (committed state). Legacy listeners read `event.booking`. */
    public readonly booking?: any,
    public readonly roomId?: string,
    public readonly guestId?: string,
    public readonly checkIn?: string,
    public readonly checkOut?: string,
  ) {}
}

export class BookingCancelledEvent {
  constructor(
    public readonly bookingId: string,
    public readonly reason?: string,
    public readonly propertyId?: string,
  ) {}
}

export class BookingModifiedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly changes: Record<string, { old: any; new: any }>,
    public readonly propertyId?: string,
  ) {}
}
