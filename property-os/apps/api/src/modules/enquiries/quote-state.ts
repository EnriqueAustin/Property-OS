import { isAutoCancelled } from '../bookings/booking-holds';
import { EnquiryStatus } from './entities/enquiry.entity';
import { QuoteStatus } from './entities/enquiry-quote.entity';

export type QuoteState =
  | 'open'
  | 'accepted'
  | 'expired'
  | 'replaced'
  | 'withdrawn';

/** What a quote means right now. A booking whose hold ran out no longer counts as accepted. */
export function quoteState(
  quote: { status: QuoteStatus; expires_at: Date },
  enquiryStatus: EnquiryStatus,
  booking:
    | { status: string; cancellation_reason?: string | null }
    | null
    | undefined,
): QuoteState {
  if (quote.status === QuoteStatus.REPLACED) return 'replaced';
  if (quote.status === QuoteStatus.WITHDRAWN) return 'withdrawn';
  if (quote.status === QuoteStatus.ACCEPTED && !isAutoCancelled(booking))
    return 'accepted';
  if (enquiryStatus === EnquiryStatus.LOST) return 'withdrawn';
  return new Date(quote.expires_at).getTime() <= Date.now()
    ? 'expired'
    : 'open';
}
