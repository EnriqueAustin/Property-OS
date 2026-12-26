/**
 * Typed shapes for the Channex.io Open Channel Manager API.
 *
 * Channex is a channel-manager partner that fans a single ARI (availability,
 * rates, inventory) feed out to Booking.com, Airbnb, Expedia and many other
 * OTAs, and funnels their reservations back as a single "booking revisions"
 * feed. PropertyOS integrates against Channex rather than certifying with each
 * OTA directly.
 *
 * Endpoints and payload fields that we could not confirm against a live
 * account are marked `TODO(verify-api)` at their call sites in channex.client.ts.
 */

/** A Channex JSON:API-style resource envelope. */
export interface ChannexResource<A = Record<string, any>> {
  id: string;
  type: string;
  attributes: A;
}

export interface ChannexListResponse<A = Record<string, any>> {
  data: ChannexResource<A>[];
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    [k: string]: any;
  };
}

export interface ChannexSingleResponse<A = Record<string, any>> {
  data: ChannexResource<A>;
}

// --- Properties -------------------------------------------------------------

export interface ChannexPropertyAttributes {
  title: string;
  currency: string;
  email?: string;
  phone?: string;
  country?: string;
  state?: string;
  city?: string;
  address?: string;
  zip_code?: string;
  timezone?: string;
  group_id?: string;
}

// --- Room types -------------------------------------------------------------

export interface ChannexRoomTypeAttributes {
  title: string;
  property_id: string;
  count_of_rooms: number;
  occ_adults?: number;
  occ_children?: number;
  occ_infants?: number;
  default_occupancy?: number;
}

// --- Rate plans -------------------------------------------------------------

export interface ChannexRatePlanAttributes {
  title: string;
  property_id: string;
  room_type_id: string;
  currency?: string;
  sell_mode?: 'per_room' | 'per_person';
  rate_mode?: 'manual' | 'derived' | 'auto';
  options?: Array<{ occupancy: number; is_primary?: boolean; rate?: number }>;
}

// --- ARI update values ------------------------------------------------------

/** One availability (inventory count) update row for POST /availability. */
export interface ChannexAvailabilityValue {
  property_id: string;
  room_type_id: string;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD (inclusive)
  availability: number;
}

/** One rate / restriction update row for POST /restrictions. */
export interface ChannexRestrictionValue {
  property_id: string;
  rate_plan_id: string;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD (inclusive)
  rate?: number;
  min_stay_arrival?: number;
  min_stay_through?: number;
  max_stay?: number;
  closed_to_arrival?: boolean;
  closed_to_departure?: boolean;
  stop_sell?: boolean;
}

// --- Booking revisions feed -------------------------------------------------

export type ChannexRevisionStatus =
  | 'new'
  | 'modified'
  | 'cancelled'
  | 'confirmed';

export interface ChannexRevisionCustomer {
  name?: string;
  surname?: string;
  mail?: string;
  phone?: string;
  country?: string;
  language?: string;
}

export interface ChannexRevisionRoom {
  room_type_id?: string;
  rate_plan_id?: string;
  checkin_date: string; // YYYY-MM-DD
  checkout_date: string; // YYYY-MM-DD
  occupancy?: { adults?: number; children?: number; infants?: number };
  amount?: string | number;
  guests?: Array<{ name?: string; surname?: string }>;
}

export interface ChannexRevisionAttributes {
  /** Stable id of the reservation across revisions. */
  unique_id: string;
  /** Monotonic revision id — what we acknowledge and dedupe on. */
  revision_id?: string;
  status: ChannexRevisionStatus;
  property_id: string;
  ota_name?: string;
  ota_reservation_code?: string;
  currency?: string;
  amount?: string | number;
  arrival_date?: string;
  departure_date?: string;
  inserted_at?: string;
  customer?: ChannexRevisionCustomer;
  rooms?: ChannexRevisionRoom[];
  services?: any[];
  notes?: string;
}

export interface ChannexWebhookPayload {
  event?: string;
  /** Channex posts the property and (for booking events) the revision/booking id. */
  property_id?: string;
  booking_id?: string;
  revision_id?: string;
  payload?: Record<string, any>;
  [k: string]: any;
}

export interface ChannexClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  maxRetries?: number;
}
