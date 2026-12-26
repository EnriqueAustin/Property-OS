'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { DataList, ErrorState, Money, PageHeader, Panel, Skeleton } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { PeriodPicker, periodLabel, periodName, thisMonth, type Period } from './period';

interface FinancialSummary {
  grossRevenue: number;
  totalRefunds: number;
  netRevenue: number;
  vatRate: number;
  vatAmount: number;
  revenueExVat: number;
  depositsCollected: number;
  balancesCollected: number;
  fullPayments: number;
  completedPayments: number;
  failedPayments: number;
  pendingPayments: number;
}

interface TaxPeriod {
  period: string;
  grossRevenue: number;
  refunds: number;
  vatAmount: number;
  revenueExVat: number;
}

interface RefundReport {
  summary: { totalRefunds: number; totalAmount: number };
  pending: { count: number; totalAmount: number };
}

interface Owing {
  bookingId: string;
  referenceNumber: string;
  checkIn: string;
  balance: number;
}

interface OutstandingReport {
  totalOutstanding: number;
  bookingCount: number;
  aging: { within7Days: number; within30Days: number; over30Days: number };
  bookings: Owing[];
}

interface PaymentMethod {
  provider: string;
  paymentType: string;
  count: number;
  totalAmount: number;
}

interface Loaded {
  summary: FinancialSummary;
  tax: TaxPeriod[];
  refunds: RefundReport;
  outstanding: OutstandingReport;
  methods: PaymentMethod[];
}

const PROVIDER: Record<string, string> = { payfast: 'PayFast', eft: 'EFT', cash: 'Cash', card_manual: 'Card machine' };
const TYPE: Record<string, string> = { deposit: 'deposits', full: 'full payments', balance: 'balances', refund: 'refunds' };

function Line({ label, note, children, strong }: { label: string; note?: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className={strong ? 'flex items-baseline justify-between gap-4 border-t border-border pt-3 font-semibold' : 'flex items-baseline justify-between gap-4'}>
      <dt className="min-w-0">
        {label}
        {note && <span className="block text-sm font-normal text-muted">{note}</span>}
      </dt>
      <dd className="shrink-0">{children}</dd>
    </div>
  );
}

export default function FinancialPage() {
  const { property } = useAuth();
  const propertyId = property?.id;
  const [period, setPeriod] = useState<Period>(thisMonth);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setData(null);
    setError('');
    const q = `startDate=${period.startDate}&endDate=${period.endDate}`;
    const base = `/properties/${propertyId}/reports`;
    try {
      const [summary, tax, refunds, outstanding, methods] = await Promise.all([
        api.get<FinancialSummary>(`${base}/financial-summary?${q}`),
        api.get<TaxPeriod[]>(`${base}/tax?${q}&groupBy=month`),
        api.get<RefundReport>(`${base}/refunds?${q}`),
        api.get<OutstandingReport>(`${base}/outstanding-balances`),
        api.get<PaymentMethod[]>(`${base}/payment-methods?${q}`),
      ]);
      setData({ summary, tax: Array.isArray(tax) ? tax : [], refunds, outstanding, methods: Array.isArray(methods) ? methods : [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The figures didn't load.");
    }
  }, [propertyId, period]);

  useEffect(() => { void load(); }, [load]);

  const label = periodLabel(period);
  const vatRegistered = !!data && data.summary.vatRate > 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Money summary"
        description={<>Cash that actually came in, not the value of bookings. For who owes you now, see <Link href="/dashboard/payments" className="text-primary underline">Payments</Link>.</>}
      />
      <PeriodPicker value={period} onChange={setPeriod} />

      {error ? (
        <div className="rounded-lg border border-border bg-surface"><ErrorState message={error} onRetry={load} /></div>
      ) : !data ? (
        <div role="status" aria-label="Loading" className="space-y-4">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <Panel title={`Money in, ${label}`} description="Payments marked as paid in this period, less refunds paid back in it.">
            <dl className="space-y-3">
              <Line label="Payments received" note={`${data.summary.completedPayments} ${data.summary.completedPayments === 1 ? 'payment' : 'payments'}`}>
                <Money amount={data.summary.grossRevenue} />
              </Line>
              <Line label="Refunds paid back">
                <Money amount={-data.summary.totalRefunds} />
              </Line>
              <Line label="Kept after refunds" strong>
                <Money amount={data.summary.netRevenue} />
              </Line>
              {vatRegistered && (
                <>
                  <Line label={`VAT included (${data.summary.vatRate}%)`} note="Worked out from what you kept.">
                    <Money amount={data.summary.vatAmount} />
                  </Line>
                  <Line label="Kept before VAT">
                    <Money amount={data.summary.revenueExVat} />
                  </Line>
                </>
              )}
            </dl>
            <p className="mt-4 text-sm text-muted">
              Of the payments received: <Money amount={data.summary.depositsCollected} /> deposits, <Money amount={data.summary.balancesCollected} /> balances and{' '}
              <Money amount={data.summary.fullPayments} /> paid in full. {data.summary.pendingPayments} started but not paid, {data.summary.failedPayments} failed.
            </p>
          </Panel>

          <Panel
            flush
            title="Still to collect"
            description="Open bookings from today on that are not paid up. Not limited to the period above."
          >
            {data.outstanding.bookingCount === 0 ? (
              <DataList label="Still to collect" rows={[]} rowKey={() => ''} columns={[]} phone={() => ({ title: '' })} empty={{ title: 'Nothing to collect', body: 'Every upcoming booking is paid up.' }} />
            ) : (
              <>
                <p className="px-4 py-3 text-sm md:px-5">
                  <Money amount={data.outstanding.totalOutstanding} className="font-semibold" /> across {data.outstanding.bookingCount}{' '}
                  {data.outstanding.bookingCount === 1 ? 'booking' : 'bookings'}: <Money amount={data.outstanding.aging.within7Days} /> for stays in the next 7 days,{' '}
                  <Money amount={data.outstanding.aging.within30Days} /> for 8 to 30 days away, <Money amount={data.outstanding.aging.over30Days} /> for later.
                </p>
                <DataList
                  label="Bookings with a balance"
                  rows={data.outstanding.bookings}
                  rowKey={(b) => b.bookingId}
                  href={() => '/dashboard/payments'}
                  openLabel={(b) => `Collect on booking ${b.referenceNumber}`}
                  columns={[
                    { key: 'ref', header: 'Booking', cell: (b) => b.referenceNumber },
                    { key: 'in', header: 'Arrives', cell: (b) => formatDate(b.checkIn.slice(0, 10)) },
                    { key: 'bal', header: 'Owed', align: 'right', cell: (b) => <Money amount={b.balance} /> },
                  ]}
                  phone={(b) => ({ title: b.referenceNumber, aside: <Money amount={b.balance} />, detail: `Arrives ${formatDate(b.checkIn.slice(0, 10))}` })}
                  empty={{ title: '' }}
                />
              </>
            )}
          </Panel>

          <Panel flush title="By month" description={`Payments received${vatRegistered ? ' and VAT' : ''}, ${label}.`}>
            <DataList
              label="Money in by month"
              rows={data.tax}
              rowKey={(p) => p.period}
              columns={[
                { key: 'p', header: 'Month', cell: (p) => periodName(p.period) },
                { key: 'g', header: 'Received', align: 'right', cell: (p) => <Money amount={p.grossRevenue} /> },
                { key: 'r', header: 'Refunded', align: 'right', cell: (p) => <Money amount={-p.refunds} /> },
                ...(vatRegistered
                  ? [
                      { key: 'v', header: 'VAT included', align: 'right' as const, cell: (p: TaxPeriod) => <Money amount={p.vatAmount} /> },
                      { key: 'n', header: 'Before VAT', align: 'right' as const, cell: (p: TaxPeriod) => <Money amount={p.revenueExVat} /> },
                    ]
                  : []),
              ]}
              phone={(p) => ({
                title: periodName(p.period),
                aside: <Money amount={p.grossRevenue - p.refunds} className="font-medium" />,
                detail: (
                  <>
                    {vatRegistered && <>VAT included <Money amount={p.vatAmount} /></>}
                    {vatRegistered && p.refunds > 0 && ', '}
                    {p.refunds > 0 && <>refunded <Money amount={p.refunds} /></>}
                  </>
                ),
              })}
              empty={{ title: 'No payments in this period', body: 'Pick a wider period to see more.' }}
            />
          </Panel>

          <Panel flush title="How guests paid" description={`Paid payments by method and type, ${label}.`}>
            <DataList
              label="Payments by method"
              rows={data.methods}
              rowKey={(m) => `${m.provider}-${m.paymentType}`}
              columns={[
                { key: 'm', header: 'Method', cell: (m) => PROVIDER[m.provider] ?? (m.provider || 'Unknown') },
                { key: 't', header: 'For', cell: (m) => TYPE[m.paymentType] ?? m.paymentType },
                { key: 'c', header: 'Payments', align: 'right', cell: (m) => m.count },
                { key: 'a', header: 'Total', align: 'right', cell: (m) => <Money amount={m.totalAmount} /> },
              ]}
              phone={(m) => ({
                title: PROVIDER[m.provider] ?? (m.provider || 'Unknown'),
                aside: <Money amount={m.totalAmount} className="font-medium" />,
                detail: `${m.count} ${TYPE[m.paymentType] ?? m.paymentType}`,
              })}
              empty={{ title: 'No payments in this period' }}
            />
          </Panel>

          {data.refunds.summary.totalRefunds > 0 || data.refunds.pending.count > 0 ? (
            <Panel title="Refunds" description={`Requested in ${label}.`}>
              <p className="text-sm">
                {data.refunds.summary.totalRefunds} paid back, <Money amount={data.refunds.summary.totalAmount} /> in total.
                {data.refunds.pending.count > 0 && (
                  <> {data.refunds.pending.count} waiting for approval or payout (<Money amount={data.refunds.pending.totalAmount} />). <Link href="/dashboard/refunds" className="text-primary underline">Review refunds</Link>.</>
                )}
              </p>
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}
