'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, DataList, ErrorState, Field, Money, PageHeader, Panel, Select, Skeleton } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { todayYmd } from '../../lib/dates';
import { PeriodPicker, periodLabel, periodName, thisMonth, type Period } from '../financial/period';
import { Bars, Fact } from './parts';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

interface OccupancyData {
  overall: { occupancyRate: number; totalNightsAvailable: number; totalNightsSold: number };
  periods: { period: string; occupancyRate: number; nightsSold: number }[];
  byRoomType: { roomType: string; occupancyRate: number; nightsSold: number }[];
}

interface RevenueData {
  overall: { totalRevenue?: number; paymentRevenue?: number; paymentCount: number; bookedValueOfArrivals?: number; arrivalsCount?: number };
  periods: { period: string; revenue: number; paymentCount: number }[];
  byProvider: { provider: string; revenue: number; paymentCount: number }[];
}

interface SourceData {
  source: string;
  bookingCount: number;
  totalRevenue: number;
  avgBookingValue: number;
}

interface KpiData {
  adr: number;
  revpar: number;
  nightsSold: number;
  totalNightsAvailable: number;
  totalBookings: number;
  avgBookingValue: number;
}

interface YoyMonth {
  month: number;
  currentYear: { occupancyRate: number; revenue: number };
  previousYear: { occupancyRate: number; revenue: number };
}

interface YoyData {
  year: number;
  comparedTo: number;
  months: YoyMonth[];
}

interface Loaded {
  occupancy: OccupancyData;
  revenue: RevenueData;
  sources: SourceData[];
  kpi: KpiData;
}

const PROVIDER: Record<string, string> = { payfast: 'PayFast', eft: 'EFT', cash: 'Cash', card_manual: 'Card machine' };
const SOURCE: Record<string, string> = {
  direct: 'Your own booking page',
  walk_in: 'Walk-in',
  phone: 'Phone',
  manual: 'Entered by staff',
  booking_com: 'Booking.com',
  airbnb: 'Airbnb',
  expedia: 'Expedia',
  lekkeslaap: 'LekkeSlaap',
  safarinow: 'SafariNow',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EXPORTS = [
  { type: 'occupancy', label: 'Occupancy' },
  { type: 'revenue', label: 'Payments received' },
  { type: 'bookings-by-source', label: 'Bookings by source' },
  { type: 'financial-summary', label: 'Money summary' },
  { type: 'tax', label: 'VAT by month' },
  { type: 'outstanding-balances', label: 'Money still owed' },
  { type: 'payment-methods', label: 'Payment methods' },
];

const received = (r: RevenueData) => r.overall.totalRevenue ?? r.overall.paymentRevenue ?? 0;
const pct = (n: number) => `${Number(n).toLocaleString('en-ZA', { maximumFractionDigits: 1 })}%`;

export default function ReportsPage() {
  const { property } = useAuth();
  const propertyId = property?.id;
  const [period, setPeriod] = useState<Period>(thisMonth);
  const [groupBy, setGroupBy] = useState('month');
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [yoyYear, setYoyYear] = useState(() => Number(todayYmd().slice(0, 4)));
  const [yoy, setYoy] = useState<YoyData | null>(null);
  const [yoyError, setYoyError] = useState('');
  const [exportType, setExportType] = useState('occupancy');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setData(null);
    setError('');
    const q = `startDate=${period.startDate}&endDate=${period.endDate}`;
    const base = `/properties/${propertyId}/reports`;
    try {
      const [occupancy, revenue, sources, kpi] = await Promise.all([
        api.get<OccupancyData>(`${base}/occupancy?${q}&groupBy=${groupBy}`),
        api.get<RevenueData>(`${base}/revenue?${q}&groupBy=${groupBy}`),
        api.get<SourceData[]>(`${base}/bookings-by-source?${q}`),
        api.get<KpiData>(`${base}/kpi?${q}`),
      ]);
      setData({ occupancy, revenue, sources: Array.isArray(sources) ? sources : [], kpi });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The reports didn't load.");
    }
  }, [propertyId, period, groupBy]);

  const loadYoy = useCallback(async () => {
    if (!propertyId) return;
    setYoy(null);
    setYoyError('');
    try {
      setYoy(await api.get<YoyData>(`/properties/${propertyId}/reports/year-over-year?year=${yoyYear}`));
    } catch (err) {
      setYoyError(err instanceof Error ? err.message : "The year comparison didn't load.");
    }
  }, [propertyId, yoyYear]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadYoy(); }, [loadYoy]);

  const download = () => {
    if (!propertyId) return;
    const params = new URLSearchParams({ type: exportType, startDate: period.startDate, endDate: period.endDate, groupBy });
    window.open(`${API_URL}/properties/${propertyId}/reports/export/csv?${params}`, '_blank');
  };

  const label = periodLabel(period);
  const bookingsMade = data ? data.kpi.totalBookings : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Reports"
        description={<>How full you were and where bookings came from. Cash and VAT are on the <Link href="/dashboard/financial" className="text-primary underline">money summary</Link>.</>}
        actions={<Button variant="secondary" onClick={() => window.print()} className="print:hidden">Print</Button>}
      />
      <div className="space-y-3 print:hidden">
        <PeriodPicker value={period} onChange={setPeriod} />
        <Field label="Group by" className="w-40">
          <Select value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
          </Select>
        </Field>
      </div>

      {error ? (
        <div className="rounded-lg border border-border bg-surface"><ErrorState message={error} onRetry={load} /></div>
      ) : !data ? (
        <div role="status" aria-label="Loading" className="space-y-4">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <Panel title={`The numbers, ${label}`} description="Each line says what it counts.">
            <dl className="divide-y divide-border">
              <Fact label="Occupancy" value={pct(data.occupancy.overall.occupancyRate)}>
                {data.occupancy.overall.totalNightsSold} of {data.occupancy.overall.totalNightsAvailable} room nights were booked.
              </Fact>
              <Fact label="Payments received" value={<Money amount={received(data.revenue)} />}>
                {data.revenue.overall.paymentCount} payments marked as paid in the period, before refunds.
              </Fact>
              <Fact label="Bookings made" value={bookingsMade}>
                Bookings created in the period, leaving out cancelled and no-show ones. Not the same as stays in the period.
              </Fact>
              <Fact label="Average booking value" value={<Money amount={data.kpi.avgBookingValue} />}>
                Total price of those {bookingsMade} bookings divided by {bookingsMade}. Includes the whole stay, whether or not it is paid.
              </Fact>
              <Fact label="Average room rate" value={<Money amount={data.kpi.adr} />}>
                Payments received divided by room nights booked.
              </Fact>
              <Fact label="Revenue per available room" value={<Money amount={data.kpi.revpar} />}>
                Payments received divided by every room night you had on sale, sold or not.
              </Fact>
              {data.revenue.overall.bookedValueOfArrivals !== undefined && (
                <Fact label="Value of stays arriving" value={<Money amount={data.revenue.overall.bookedValueOfArrivals} />}>
                  {data.revenue.overall.arrivalsCount ?? 0} bookings with a check-in in the period, paid or not.
                </Fact>
              )}
            </dl>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Occupancy over time" description={`Share of room nights booked, by ${groupBy}.`}>
              <Bars
                label="Occupancy"
                empty="No room nights in this period."
                rows={data.occupancy.periods.map((p) => ({ key: p.period, name: periodName(p.period), value: p.occupancyRate, text: pct(p.occupancyRate) }))}
                max={100}
              />
            </Panel>
            <Panel title="Payments received over time" description={`Paid payments, by ${groupBy}.`}>
              <Bars
                label="Payments received"
                empty="No payments in this period."
                rows={data.revenue.periods.map((p) => ({ key: p.period, name: periodName(p.period), value: p.revenue, text: <Money amount={p.revenue} /> }))}
              />
            </Panel>
          </div>

          <Panel flush title="By room type" description={`Share of each room type's nights booked, ${label}.`}>
            <DataList
              label="Occupancy by room type"
              rows={data.occupancy.byRoomType}
              rowKey={(r) => r.roomType}
              columns={[
                { key: 'n', header: 'Room type', cell: (r) => r.roomType },
                { key: 's', header: 'Nights booked', align: 'right', cell: (r) => r.nightsSold },
                { key: 'o', header: 'Occupancy', align: 'right', cell: (r) => pct(r.occupancyRate) },
              ]}
              phone={(r) => ({ title: r.roomType, aside: pct(r.occupancyRate), detail: `${r.nightsSold} nights booked` })}
              empty={{ title: 'No rooms set up yet', body: 'Add rooms and room types to see occupancy.' }}
            />
          </Panel>

          <Panel flush title="Where bookings came from" description={`Bookings made in ${label}, leaving out cancelled and no-show ones.`}>
            <DataList
              label="Bookings by source"
              rows={data.sources}
              rowKey={(s) => s.source}
              columns={[
                { key: 'n', header: 'Source', cell: (s) => SOURCE[s.source] ?? (s.source || 'Unknown') },
                { key: 'c', header: 'Bookings', align: 'right', cell: (s) => s.bookingCount },
                { key: 'a', header: 'Average booking', align: 'right', cell: (s) => <Money amount={s.avgBookingValue} /> },
                { key: 't', header: 'Total price', align: 'right', cell: (s) => <Money amount={s.totalRevenue} /> },
              ]}
              phone={(s) => ({
                title: SOURCE[s.source] ?? (s.source || 'Unknown'),
                aside: <Money amount={s.totalRevenue} className="font-medium" />,
                detail: <>{s.bookingCount} {s.bookingCount === 1 ? 'booking' : 'bookings'}, average <Money amount={s.avgBookingValue} /></>,
              })}
              empty={{ title: 'No bookings made in this period', body: 'Pick a wider period to see more.' }}
            />
          </Panel>

          <Panel flush title="How guests paid" description={`Payments received by method, ${label}.`}>
            <DataList
              label="Payments by method"
              rows={data.revenue.byProvider}
              rowKey={(p) => p.provider}
              columns={[
                { key: 'n', header: 'Method', cell: (p) => PROVIDER[p.provider] ?? (p.provider || 'Unknown') },
                { key: 'c', header: 'Payments', align: 'right', cell: (p) => p.paymentCount },
                { key: 'a', header: 'Total', align: 'right', cell: (p) => <Money amount={p.revenue} /> },
              ]}
              phone={(p) => ({ title: PROVIDER[p.provider] ?? (p.provider || 'Unknown'), aside: <Money amount={p.revenue} className="font-medium" />, detail: `${p.paymentCount} payments` })}
              empty={{ title: 'No payments in this period' }}
            />
          </Panel>
        </>
      )}

      <Panel
        flush
        title={yoy ? `${yoy.year} compared with ${yoy.comparedTo}` : 'Year compared with last year'}
        description="Occupancy and payments received, month by month."
        actions={
          <span className="flex items-center gap-1 print:hidden">
            <Button size="sm" variant="secondary" onClick={() => setYoyYear(yoyYear - 1)} aria-label="Previous year">{yoyYear - 1}</Button>
            <Button size="sm" variant="secondary" onClick={() => setYoyYear(yoyYear + 1)} aria-label="Next year">{yoyYear + 1}</Button>
          </span>
        }
      >
        <DataList
          label="Year compared with last year"
          rows={yoy?.months ?? null}
          rowKey={(m) => String(m.month)}
          loading={!yoy && !yoyError}
          error={yoyError}
          onRetry={loadYoy}
          columns={[
            { key: 'm', header: 'Month', cell: (m) => MONTHS[m.month - 1] },
            { key: 'op', header: yoy ? `Occupancy ${yoy.comparedTo}` : 'Occupancy before', align: 'right', cell: (m) => pct(m.previousYear.occupancyRate) },
            { key: 'oc', header: yoy ? `Occupancy ${yoy.year}` : 'Occupancy now', align: 'right', cell: (m) => pct(m.currentYear.occupancyRate) },
            { key: 'rp', header: yoy ? `Received ${yoy.comparedTo}` : 'Received before', align: 'right', cell: (m) => <Money amount={m.previousYear.revenue} /> },
            { key: 'rc', header: yoy ? `Received ${yoy.year}` : 'Received now', align: 'right', cell: (m) => <Money amount={m.currentYear.revenue} /> },
          ]}
          phone={(m) => ({
            title: MONTHS[m.month - 1],
            aside: <Money amount={m.currentYear.revenue} className="font-medium" />,
            detail: <>{pct(m.currentYear.occupancyRate)} full, was {pct(m.previousYear.occupancyRate)} and <Money amount={m.previousYear.revenue} /></>,
          })}
          empty={{ title: 'No data for that year' }}
        />
      </Panel>

      <Panel title="Download for your accountant" description={`A CSV file for ${label}.`} className="print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Report" className="w-60">
            <Select value={exportType} onChange={(e) => setExportType(e.target.value)}>
              {EXPORTS.map((r) => <option key={r.type} value={r.type}>{r.label}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" onClick={download}>Download CSV</Button>
        </div>
      </Panel>
    </div>
  );
}
