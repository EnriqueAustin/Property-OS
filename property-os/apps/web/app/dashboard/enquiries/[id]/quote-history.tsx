'use client';

import { DataList, Money, Panel, Status } from '../../../components/ui';
import { formatDate, formatDateTime } from '../../../lib/format';
import { QUOTE_STATE } from '../types';
import type { Quote } from '../types';

function QuoteState({ q }: { q: Quote }) {
  const [label, tone] = QUOTE_STATE[q.state];
  return <Status value={q.state} label={label} tone={tone} />;
}

const stay = (q: Quote) => `${formatDate(q.checkIn)} to ${formatDate(q.checkOut)}`;

export function QuoteHistory({ quotes }: { quotes: Quote[] }) {
  if (quotes.length === 0) return null;
  return (
    <Panel flush title="Quotes sent" description="Newest first. A new quote replaces the one before it.">
      <DataList
        label="Quotes sent"
        rows={quotes}
        rowKey={(q) => q.id}
        columns={[
          { key: 'sent', header: 'Sent', cell: (q) => formatDateTime(q.sentAt) },
          { key: 'stay', header: 'Stay', cell: (q) => `${q.roomType?.name ?? 'Room'}, ${stay(q)}` },
          { key: 'total', header: 'Total', align: 'right', cell: (q) => <Money amount={q.total} currency={q.currency} /> },
          { key: 'deposit', header: 'Deposit', align: 'right', cell: (q) => <Money amount={q.depositAmount} currency={q.currency} /> },
          { key: 'until', header: 'Valid until', cell: (q) => formatDateTime(q.expiresAt) },
          { key: 'state', header: 'State', cell: (q) => <QuoteState q={q} /> },
        ]}
        phone={(q) => ({
          title: <Money amount={q.total} currency={q.currency} />,
          aside: <QuoteState q={q} />,
          detail: (
            <>
              {q.roomType?.name ?? 'Room'}, {stay(q)}
              <br />
              Deposit <Money amount={q.depositAmount} currency={q.currency} /> · sent {formatDateTime(q.sentAt)}
              {q.state === 'open' && <> · valid until {formatDateTime(q.expiresAt)}</>}
              {q.acceptedAt && <> · accepted {formatDateTime(q.acceptedAt)}</>}
              {q.emailedTo && <> · emailed to {q.emailedTo}</>}
            </>
          ),
        })}
        empty={{ title: 'No quotes yet' }}
      />
    </Panel>
  );
}
