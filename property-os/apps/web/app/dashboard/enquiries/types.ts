import type { Tone } from '../../components/ui';

export type EnquiryStatus = 'new' | 'quoted' | 'accepted' | 'booked' | 'lost';
export type QuoteState = 'open' | 'accepted' | 'expired' | 'replaced' | 'withdrawn';

export interface RoomTypeRef {
  id: string;
  name: string;
}

export interface Quote {
  id: string;
  state: QuoteState;
  roomType: RoomTypeRef | null;
  ratePlanId: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  currency: string;
  suggestedTotal: number;
  total: number;
  depositAmount: number;
  note: string | null;
  terms: string | null;
  sentAt: string;
  emailedTo: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  bookingId: string | null;
}

export interface EnquiryBooking {
  id: string;
  referenceNumber: string;
  status: string;
  holdExpiresAt: string | null;
  depositAmount: number;
}

export interface Enquiry {
  id: string;
  status: EnquiryStatus;
  channel: string;
  guestName: string;
  email: string | null;
  phone: string | null;
  message: string | null;
  checkIn: string | null;
  checkOut: string | null;
  guestCount: number | null;
  roomType: RoomTypeRef | null;
  followUpOn: string | null;
  followUpDue: boolean;
  lostReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnquiryListItem extends Enquiry {
  latestQuote: Quote | null;
}

export interface Share {
  quoteId: string;
  link: string;
  whatsapp: { message: string; url: string };
}

export interface EnquiryDetail extends Enquiry {
  quotes: Quote[];
  booking: EnquiryBooking | null;
  share: Share | null;
  emailed?: boolean;
}

export interface ListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  counts: Record<EnquiryStatus, number>;
  followUpsDue: number;
}

export interface QuotePreview {
  roomType: RoomTypeRef;
  nights: number;
  currency: string;
  suggestedTotal: number;
  depositAmount: number;
  tourismLevy: number;
  available: boolean;
  freeRooms: number;
  restrictions: string[];
}

export const CHANNELS: { value: string; label: string }[] = [
  { value: 'phone', label: 'Phone call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'walk_in', label: 'Walked in' },
  { value: 'website', label: 'Website' },
  { value: 'other', label: 'Other' },
];

export const channelLabel = (value: string) => CHANNELS.find((c) => c.value === value)?.label ?? value.replace(/_/g, ' ');

export const STATUSES: EnquiryStatus[] = ['new', 'quoted', 'accepted', 'booked', 'lost'];

export const STATUS_LABEL: Record<EnquiryStatus, string> = {
  new: 'New',
  quoted: 'Quoted',
  accepted: 'Accepted',
  booked: 'Booked',
  lost: 'Lost',
};

export const QUOTE_STATE: Record<QuoteState, [string, Tone]> = {
  open: ['Open', 'info'],
  accepted: ['Accepted', 'positive'],
  expired: ['Expired', 'neutral'],
  replaced: ['Replaced', 'neutral'],
  withdrawn: ['Withdrawn', 'neutral'],
};

export function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
