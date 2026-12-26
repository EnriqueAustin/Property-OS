import { formatCurrency, formatDate } from '../../lib/format';
import { cancellationLabel, cancellationTone, plural, type Totals } from './pricing';
import type { Availability, Choice } from './types';

interface StaySummaryProps {
  choice: Choice;
  availability: Availability;
  totals: Totals;
  currency: string;
  guests: number;
  onChangeRoom?: () => void;
}

export function StaySummary({ choice, availability, totals, currency, guests, onChangeRoom }: StaySummaryProps) {
  const { room, individual, plan } = choice;
  const title = individual ? `${individual.name}, ${room.roomTypeName}` : room.roomTypeName;
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">
            {title}
            {plan && <span className="font-normal text-muted"> · {plan.name}</span>}
          </p>
          <p className="text-muted">
            {formatDate(availability.checkIn)} to {formatDate(availability.checkOut)} · {plural(availability.nights, 'night')} · {plural(guests, 'guest')}
          </p>
          {plan && <p className={cancellationTone(plan.cancellationPolicy)}>{cancellationLabel(plan.cancellationPolicy)}</p>}
        </div>
        <p className="shrink-0 text-right font-semibold tabular">{formatCurrency(totals.total, currency)}</p>
      </div>
      {onChangeRoom && (
        <button type="button" onClick={onChangeRoom} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline">
          Change room
        </button>
      )}
    </div>
  );
}
