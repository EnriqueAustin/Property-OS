'use client';

import { useState } from 'react';
import { Button, DataList, Money, Status } from '../../../components/ui';
import { formatDate } from '../../../lib/format';
import { sourceLabel } from '../types';
import type { ImportRow } from './import-api';

const FIRST = 100;

const urgency = (row: ImportRow) => (row.errors.length ? 0 : row.warnings.length ? 1 : 2);

const stay = (row: ImportRow) =>
  `${row.checkIn ? formatDate(row.checkIn) : 'No arrival date'} to ${row.checkOut ? formatDate(row.checkOut) : 'no departure date'}`;

function Outcome({ row }: { row: ImportRow }) {
  if (row.errors.length) return <Status value="problem" label="Left out" tone="critical" />;
  if (row.warnings.length) return <Status value="check" label="Check" tone="attention" />;
  return <Status value="ready" label="Ready" tone="positive" />;
}

function Findings({ row }: { row: ImportRow }) {
  if (!row.errors.length && !row.warnings.length) return null;
  return (
    <ul className="mt-1.5 space-y-1 break-words text-sm">
      {row.errors.map((e) => <li key={e.message} className="text-critical">{e.message}</li>)}
      {row.warnings.map((w) => <li key={w.message} className="text-attention-ink">{w.message}</li>)}
    </ul>
  );
}

/** Rows with a problem come first, then rows worth a second look. */
export function RowsList({ rows, label }: { rows: ImportRow[]; label: string }) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...rows].sort((a, b) => urgency(a) - urgency(b) || a.line - b.line);
  const shown = showAll ? sorted : sorted.slice(0, FIRST);

  return (
    <>
      <DataList
        label={label}
        rows={shown}
        rowKey={(row) => String(row.line)}
        empty={{ title: 'No bookings in this file' }}
        columns={[
          { key: 'line', header: 'Line', cell: (row) => <span className="tabular text-muted">{row.line}</span> },
          {
            key: 'guest',
            header: 'Booking',
            cell: (row) => (
              <div className="max-w-md">
                <span className="font-medium">{row.guestName || 'No name'}</span>
                <span className="block text-muted">{row.room || 'No room'}, {stay(row)}</span>
                <Findings row={row} />
              </div>
            ),
          },
          { key: 'source', header: 'Source', wideOnly: true, cell: (row) => sourceLabel(row.source) },
          { key: 'total', header: 'Total', align: 'right', cell: (row) => <Money amount={row.total} /> },
          { key: 'paid', header: 'Paid', align: 'right', cell: (row) => <Money amount={row.paid} /> },
          { key: 'outcome', header: 'Result', cell: (row) => <Outcome row={row} /> },
        ]}
        phone={(row) => ({
          title: <span className="break-words">{row.guestName || 'No name'}</span>,
          aside: <Outcome row={row} />,
          detail: (
            <>
              {row.room || 'No room'}, {stay(row)}
              <br />
              Line {row.line} · Total <Money amount={row.total} /> · Paid <Money amount={row.paid} />
              <Findings row={row} />
            </>
          ),
        })}
      />
      {!showAll && sorted.length > FIRST && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm md:px-5">
          <span className="text-muted">Showing {FIRST} of {sorted.length} bookings</span>
          <Button size="sm" variant="secondary" onClick={() => setShowAll(true)}>Show all</Button>
        </div>
      )}
    </>
  );
}
