import { Panel } from '../../components/ui';
import { Rows } from '../../components/guest/rows';
import { formatCurrency, formatDate, formatDateTime, formatTime } from '../../lib/format';
import { PhotoStrip } from '../../book/[slug]/photo-strip';
import type { PublicQuote } from './types';

export function Offer({ quote }: { quote: PublicQuote }) {
  const { room, property, currency } = quote;
  const money = (n: number) => <span className="tabular">{formatCurrency(n, currency)}</span>;
  const rows = [
    { label: 'Check-in', value: `${formatDate(quote.checkIn)}${property.checkInTime ? `, from ${formatTime(property.checkInTime)}` : ''}` },
    { label: 'Check-out', value: `${formatDate(quote.checkOut)}${property.checkOutTime ? `, by ${formatTime(property.checkOutTime)}` : ''}` },
    { label: 'Length of stay', value: `${quote.nights} night${quote.nights === 1 ? '' : 's'}, ${quote.guestCount} guest${quote.guestCount === 1 ? '' : 's'}` },
    { label: 'Total for the stay', value: money(quote.total), strong: true },
    ...(quote.depositAmount > 0
      ? [
          { label: 'Deposit to hold the room', value: money(quote.depositAmount), strong: true },
          { label: 'Balance, paid at check-in', value: money(quote.balanceAmount) },
        ]
      : []),
    ...(quote.tourismLevy > 0 ? [{ label: 'Tourism levy, on top of the total', value: money(quote.tourismLevy) }] : []),
  ];

  return (
    <div className="space-y-4">
      <article className="overflow-hidden rounded-lg border border-border bg-surface">
        <PhotoStrip photos={room.photos} label={room.name} />
        <div className="p-4">
          <h2 className="text-lg font-semibold">{room.name}</h2>
          {room.description && <p className="mt-1 text-sm text-muted">{room.description}</p>}
        </div>
      </article>

      {quote.note && (
        <Panel title={`A note from ${property.name}`}>
          <p className="whitespace-pre-line text-sm">{quote.note}</p>
        </Panel>
      )}

      <Panel title="What is offered">
        <Rows rows={rows} />
        <p className="mt-3 text-sm text-muted">This quote {quote.state === 'open' ? 'is' : 'was'} valid until {formatDateTime(quote.expiresAt)}.</p>
      </Panel>

      {quote.terms && (
        <Panel title="Terms and cancellation">
          <p className="whitespace-pre-line text-sm text-muted">{quote.terms}</p>
        </Panel>
      )}
    </div>
  );
}
