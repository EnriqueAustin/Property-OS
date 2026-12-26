export interface RoomTypeLite {
  id: string;
  name: string;
}

export interface Mapping {
  id: string;
  room_type_id: string;
  room_type?: RoomTypeLite;
}

export interface Channel {
  id: string;
  type: string;
  name: string;
  status: string;
  ical_import_url: string | null;
  commission_percent: number;
  rate_markup_percent: number;
  sync_interval_minutes: number;
  last_sync_at: string | null;
  last_sync_error: string | null;
  channex_property_id?: string | null;
  mappings: Mapping[];
}

export interface SyncLog {
  id: string;
  direction: string;
  status: string;
  bookings_imported: number;
  conflicts_found: number;
  error_message: string | null;
  created_at: string;
}

export const SOURCES: Record<string, string> = {
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  expedia: 'Expedia',
  lekkeslaap: 'LekkeSlaap',
  safarinow: 'SafariNow',
  ical: 'Another calendar',
};

export function sourceLabel(type: string): string {
  return type === 'channex' ? 'Channex' : SOURCES[type] ?? type;
}

export const STATE: Record<string, [string, 'positive' | 'neutral' | 'critical']> = {
  active: ['Working', 'positive'],
  paused: ['Paused', 'neutral'],
  error: ['Problem', 'critical'],
  disconnected: ['Disconnected', 'neutral'],
};
