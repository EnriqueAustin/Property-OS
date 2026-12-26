export interface CalendarRoom {
  id: string;
  name: string;
  room_type: { id: string; name: string } | null;
  days: { date: string; status: string; price: number }[];
}

export interface CalendarBooking {
  id: string;
  reference_number: string;
  check_in: string;
  check_out: string;
  status: string;
  source: string;
  room_id: string;
  total_price?: number | string;
  guest: { first_name: string; last_name: string } | null;
}

export const SOURCE_LABEL: Record<string, string> = {
  direct: 'Your website',
  booking_com: 'Booking.com',
  airbnb: 'Airbnb',
  expedia: 'Expedia',
  lekkeslaap: 'LekkeSlaap',
  safarinow: 'SafariNow',
  walk_in: 'Walk-in',
  phone: 'Phone',
  manual: 'Added by staff',
};

export const isClosed = (status: string) => status === 'blocked' || status === 'maintenance';
