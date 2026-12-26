'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataList, Field, Money, PageHeader, Panel, Select, Status } from '../../components/ui';
import type { Tone } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { arrivalInWords, daysUntil } from './arrival';
import { CollectDialog, type Owed } from './collect-dialog';

interface Payment {
  id: string;
  amount: number;
  currency: string;
  payment_type: string;
  status: string;
  provider: string;
  paid_at: string | null;
  created_at: string;
  booking: { reference_number: string } | null;
}

interface PaymentMeta {
  page: number;
  totalPages: number;
  total: number;
}

interface Balance {
  bookingId: string;
  referenceNumber: string;
  checkIn: string;
  totalPrice: number;
  totalPaid: number;
  balance: number;
  currency: string;
}

interface BookingName {
  id: string;
  guest: { first_name: string; last_name: string } | null;
}

const STATUS: Record<string, [string, Tone]> = {
  completed: ['Paid', 'positive'],
  pending: ['Waiting', 'attention'],
  processing: ['Processing', 'info'],
  failed: ['Failed', 'critical'],
  refunded: ['Refunded', 'neutral'],
  voided: ['Voided', 'neutral'],
};

const PROVIDER: Record<string, string> = { payfast: 'PayFast', eft: 'EFT', cash: 'Cash', card_manual: 'Card machine' };
const TYPE: Record<string, string> = { deposit: 'Deposit', full: 'Full payment', balance: 'Balance', refund: 'Refund' };

export default function PaymentsPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const [owed, setOwed] = useState<Owed[] | null>(null);
  const [owedError, setOwedError] = useState('');
  const [collecting, setCollecting] = useState<Owed | null>(null);

  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [meta, setMeta] = useState<PaymentMeta>({ page: 1, totalPages: 1, total: 0 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [ledgerError, setLedgerError] = useState('');

  const canNames = can('bookings:view');
  const canManage = can('payments:manage');

  const loadOwed = useCallback(async () => {
    if (!propertyId) return;
    setOwedError('');
    try {
      const balances = await api.get<Balance[]>(`/properties/${propertyId}/outstanding-balances`);
      const names = new Map<string, string>();
      if (canNames && balances.length > 0) {
        try {
          const res = await api.get<{ data: BookingName[] }>(`/properties/${propertyId}/bookings?limit=100`);
          for (const b of res.data ?? []) {
            if (b.guest) names.set(b.id, `${b.guest.first_name} ${b.guest.last_name}`.trim());
          }
        } catch {
          // Names are a nicety; the booking reference still identifies the row.
        }
      }
      setOwed(
        balances
          .map((b) => ({ ...b, guestName: names.get(b.bookingId) ?? null }))
          .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
      );
    } catch (err) {
      setOwedError(err instanceof Error ? err.message : "Money owed didn't load.");
    }
  }, [propertyId, canNames]);

  const loadLedger = useCallback(async () => {
    if (!propertyId) return;
    setPayments(null);
    setLedgerError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    try {
      const res = await api.get<{ data: Payment[]; meta: PaymentMeta }>(`/properties/${propertyId}/payments?${params}`);
      setPayments(res.data ?? []);
      setMeta(res.meta ?? { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : "Payments didn't load.");
    }
  }, [propertyId, page, status]);

  useEffect(() => { void loadOwed(); }, [loadOwed]);
  useEffect(() => { void loadLedger(); }, [loadLedger]);

  const currencies = new Set((owed ?? []).map((o) => o.currency));
  const total = (owed ?? []).reduce((sum, o) => sum + o.balance, 0);
  const owedSummary =
    owed && owed.length > 0
      ? `${owed.length} ${owed.length === 1 ? 'booking owes' : 'bookings owe'} money${currencies.size === 1 ? ', ' : '.'}`
      : 'Open bookings that have not been paid in full, earliest arrival first.';

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Payments" description="Who owes you money now, then every payment that came in." />

      <Panel
        flush
        title="Owed now"
        description={
          <>
            {owedSummary}
            {owed && owed.length > 0 && currencies.size === 1 && <> <Money amount={total} currency={[...currencies][0]} /> in total.</>}
          </>
        }
      >
        <DataList
          label="Bookings with money owed"
          rows={owed}
          rowKey={(o) => o.bookingId}
          loading={!owed && !owedError}
          error={owedError}
          onRetry={loadOwed}
          onOpen={canManage ? setCollecting : undefined}
          openLabel={(o) => `Collect payment from ${o.guestName ?? o.referenceNumber}`}
          empty={{ title: 'Nobody owes you anything', body: 'Every open booking is paid up.' }}
          columns={[
            { key: 'guest', header: 'Guest', cell: (o) => o.guestName ?? o.referenceNumber },
            { key: 'ref', header: 'Booking', cell: (o) => o.referenceNumber },
            { key: 'arrival', header: 'Arrival', cell: (o) => <span className={daysUntil(o.checkIn) <= 3 ? 'font-medium text-attention-ink' : undefined}>{arrivalInWords(o.checkIn)}</span> },
            { key: 'owed', header: 'Owed', align: 'right', cell: (o) => <Money amount={o.balance} currency={o.currency} /> },
            { key: 'act', header: '', cell: () => (canManage ? <span className="text-primary">Collect</span> : null) },
          ]}
          phone={(o) => ({
            title: o.guestName ?? o.referenceNumber,
            aside: <Money amount={o.balance} currency={o.currency} className="font-medium" />,
            detail: (
              <>
                <span className={daysUntil(o.checkIn) <= 3 ? 'font-medium text-attention-ink' : undefined}>{arrivalInWords(o.checkIn)}</span>
                {o.guestName && <span className="block">{o.referenceNumber}</span>}
                {canManage && <span className="mt-1 block font-medium text-primary">Send link or record payment</span>}
              </>
            ),
          })}
        />
      </Panel>

      <Panel
        flush
        title="All payments"
        description={status ? `Showing ${STATUS[status]?.[0].toLowerCase() ?? status} payments, newest first.` : 'Every payment attempt, newest first.'}
        actions={
          <Field label="Show" className="w-44">
            <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All payments</option>
              <option value="completed">Paid</option>
              <option value="pending">Waiting</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </Select>
          </Field>
        }
      >
        <DataList
          label="Payments"
          rows={payments}
          rowKey={(p) => p.id}
          loading={!payments && !ledgerError}
          error={ledgerError}
          onRetry={loadLedger}
          empty={{ title: status ? 'No payments with that status' : 'No payments yet', body: status ? 'Try a different filter.' : 'Payments appear here as guests pay deposits and balances.' }}
          columns={[
            { key: 'date', header: 'Date', cell: (p) => formatDateTime(p.paid_at ?? p.created_at) },
            { key: 'ref', header: 'Booking', cell: (p) => p.booking?.reference_number ?? '–' },
            { key: 'type', header: 'For', cell: (p) => TYPE[p.payment_type] ?? p.payment_type },
            { key: 'how', header: 'Paid by', cell: (p) => PROVIDER[p.provider] ?? p.provider ?? '–' },
            { key: 'status', header: 'Status', cell: (p) => <PaymentStatus value={p.status} /> },
            { key: 'amount', header: 'Amount', align: 'right', cell: (p) => <Money amount={p.amount} currency={p.currency} /> },
          ]}
          phone={(p) => ({
            title: `${p.booking?.reference_number ?? 'Payment'} · ${TYPE[p.payment_type] ?? p.payment_type}`,
            aside: <Money amount={p.amount} currency={p.currency} className="font-medium" />,
            detail: (
              <>
                <PaymentStatus value={p.status} /> {PROVIDER[p.provider] ?? p.provider} · {formatDateTime(p.paid_at ?? p.created_at)}
              </>
            ),
          })}
        />
        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted md:px-5">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {meta.page} of {meta.totalPages}</span>
            <Button variant="secondary" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </Panel>

      {propertyId && (
        <CollectDialog
          propertyId={propertyId}
          owed={collecting}
          onClose={() => setCollecting(null)}
          onRecorded={() => { void loadOwed(); void loadLedger(); }}
        />
      )}
    </div>
  );
}

function PaymentStatus({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, 'neutral' as Tone];
  return <Status value={value} label={label} tone={tone} />;
}
