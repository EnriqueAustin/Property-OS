import { Mail, Phone } from 'lucide-react';
import { LinkButton, Notice, Panel } from '../../components/ui';
import { HoldNotice } from '../../components/guest/hold-notice';
import { formatCurrency, formatDateTime } from '../../lib/format';
import type { PublicQuote } from './types';

function Contact({ quote }: { quote: PublicQuote }) {
  const { phone, email, name } = quote.property;
  if (!phone && !email) return null;
  return (
    <div className="mt-4 flex flex-col gap-2">
      {phone && (
        <LinkButton href={`tel:${phone.replace(/\s/g, '')}`} variant="secondary" icon={<Phone size={16} aria-hidden />}>
          Call {name}, {phone}
        </LinkButton>
      )}
      {email && (
        <LinkButton href={`mailto:${email}`} variant="secondary" icon={<Mail size={16} aria-hidden />}>
          Email {email}
        </LinkButton>
      )}
    </div>
  );
}

function StatePanel({ title, children, quote, book }: { title: string; children: string; quote: PublicQuote; book?: boolean }) {
  return (
    <Panel>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{children}</p>
      {book && (
        <div className="mt-4">
          <LinkButton href={`/book/${quote.property.slug}`} className="w-full">
            See what is available
          </LinkButton>
        </div>
      )}
      <Contact quote={quote} />
    </Panel>
  );
}

/** The quote cannot be accepted: says why, and what the guest can do instead. */
export function QuoteUnavailable({ quote, notice }: { quote: PublicQuote; notice?: string }) {
  const name = quote.property.name;
  return (
    <div className="space-y-4">
      {notice && <Notice tone="attention">{notice}</Notice>}
      {quote.state === 'expired' && (
        <StatePanel quote={quote} book title="This quote has expired">
          {`It was valid until ${formatDateTime(quote.expiresAt)}. The room is no longer held for you, and prices may have changed. Ask ${name} for a new quote, or check what is free now.`}
        </StatePanel>
      )}
      {quote.state === 'replaced' && (
        <StatePanel quote={quote} title="A newer quote has replaced this one">
          {`${name} sent you an updated quote, so this one can no longer be accepted. Please open the latest link they sent you, or get in touch if you cannot find it.`}
        </StatePanel>
      )}
      {quote.state === 'withdrawn' && (
        <StatePanel quote={quote} book title="This quote was withdrawn">
          {`${name} has withdrawn this quote, so it can no longer be accepted. Get in touch with them if you still want to stay.`}
        </StatePanel>
      )}
      {quote.state === 'open' && !quote.available && (
        <StatePanel quote={quote} book title="This room is no longer free for your dates">
          {`The room in this quote has been taken, so it cannot be held for you. ${name} may have another room for ${quote.nights} night${quote.nights === 1 ? '' : 's'} from the same date.`}
        </StatePanel>
      )}
    </div>
  );
}

export function QuoteAccepted({ quote }: { quote: PublicQuote }) {
  const booking = quote.booking;
  const owing = quote.depositAmount;
  return (
    <Panel>
      <h2 className="text-lg font-semibold">This quote has been accepted</h2>
      {booking ? (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted">
            Booking reference <span className="font-semibold text-ink tabular">{booking.referenceNumber}</span>.
          </p>
          <HoldNotice status={booking.status} holdExpiresAt={booking.holdExpiresAt} depositAmount={owing} currency={quote.currency} />
          {booking.status === 'pending' && (
            <LinkButton href={`/pay/${encodeURIComponent(booking.referenceNumber)}`} className="w-full">
              Pay the deposit of {formatCurrency(owing, quote.currency)}
            </LinkButton>
          )}
          <LinkButton href={`/guest?ref=${encodeURIComponent(booking.referenceNumber)}`} variant="secondary" className="w-full">
            Manage my booking
          </LinkButton>
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">The booking is with {quote.property.name}. Contact them if you need anything.</p>
      )}
      <Contact quote={quote} />
    </Panel>
  );
}
