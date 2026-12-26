export type QuoteState = 'open' | 'accepted' | 'expired' | 'replaced' | 'withdrawn';

export interface PublicQuote {
  state: QuoteState;
  available: boolean;
  property: {
    name: string;
    slug: string;
    location: string | null;
    phone: string | null;
    email: string | null;
    logoUrl: string | null;
    coverImageUrl: string | null;
    checkInTime: string | null;
    checkOutTime: string | null;
  };
  room: { name: string; description: string | null; photos: string[] };
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  currency: string;
  total: number;
  depositAmount: number;
  balanceAmount: number;
  tourismLevy: number;
  note: string | null;
  terms: string | null;
  expiresAt: string;
  booking: { referenceNumber: string; status: string; holdExpiresAt: string | null } | null;
}

export interface AcceptResult {
  referenceNumber: string;
  status: string;
  holdExpiresAt: string | null;
  checkIn: string;
  checkOut: string;
  currency: string;
  total: number;
  depositAmount: number;
  guestSession: { token: string; bookingId: string } | null;
  accessLinkEmailed: boolean;
}
