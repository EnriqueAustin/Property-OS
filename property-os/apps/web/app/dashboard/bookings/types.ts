export interface BookingGuest {
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
}

export interface Booking {
  id: string;
  reference_number: string;
  check_in: string;
  check_out: string;
  nights: number;
  status: string;
  source: string;
  total_price: number;
  currency: string;
  deposit_amount: number | null;
  hold_expires_at: string | null;
  booked_at: string | null;
  guest_count: number | null;
  guest: BookingGuest | null;
  room: { name: string; room_type?: { name: string } | null } | null;
}

export interface BookingDetail extends Booking {
  special_requests: string | null;
  internal_notes: string | null;
  nightly_rate: number;
  cancellation_reason: string | null;
  created_at: string;
}

export interface PaymentSummary {
  totalOwed: number;
  totalPaid: number;
  totalRefunded: number;
  balance: number;
  fullyPaid: boolean;
}

export const STATUSES = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show'];

export const SOURCES: { value: string; label: string }[] = [
  { value: 'direct', label: 'Direct' },
  { value: 'phone', label: 'Phone' },
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'manual', label: 'Entered by hand' },
  { value: 'booking_com', label: 'Booking.com' },
  { value: 'airbnb', label: 'Airbnb' },
  { value: 'expedia', label: 'Expedia' },
  { value: 'lekkeslaap', label: 'LekkeSlaap' },
  { value: 'safarinow', label: 'SafariNow' },
];

/** The API rejects these for staff-made bookings; they arrive only from the channel feeds. */
export const FEED_ONLY_SOURCES = ['lekkeslaap', 'safarinow'];

export const sourceLabel = (value: string) => SOURCES.find((s) => s.value === value)?.label ?? value.replace(/_/g, ' ');

export const guestName = (b: { guest: BookingGuest | null }) => (b.guest ? `${b.guest.first_name} ${b.guest.last_name}`.trim() : 'No guest');

const DEFAULT_HOLD_MINUTES = 30;

/** When a pending direct booking's room is released. Mirrors the API's holdExpiryOf, which the list does not return. */
export function holdExpiry(b: Pick<Booking, 'status' | 'source' | 'hold_expires_at' | 'booked_at'>): string | null {
  if (b.status !== 'pending' || b.source !== 'direct') return null;
  if (b.hold_expires_at) return b.hold_expires_at;
  if (!b.booked_at) return null;
  return new Date(new Date(b.booked_at).getTime() + DEFAULT_HOLD_MINUTES * 60_000).toISOString();
}
