'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Search, Upload } from 'lucide-react';
import { Button, DataList, Field, Input, LinkButton, Money, PageHeader, Panel, Select, Skeleton, Status } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatDate, formatDateTime } from '../../lib/format';
import { errorText } from '../_catalog/use-load';
import { BookingDetail } from './booking-detail';
import { BookingFormDialog } from './booking-form-dialog';
import { SOURCES, STATUSES, guestName, holdExpiry, sourceLabel } from './types';
import type { Booking } from './types';

interface Meta {
  page: number;
  totalPages: number;
  total: number;
}

const statusName = (s: string) => (s === 'pending' ? 'Awaiting deposit' : s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));

function Pending({ b, bare }: { b: Booking; bare?: boolean }) {
  if (b.status !== 'pending') return null;
  const hold = holdExpiry(b);
  const deposit = Number(b.deposit_amount) || 0;
  return (
    <>
      {deposit > 0 && <>{!bare && ' · '}Deposit <Money amount={deposit} currency={b.currency} /> due</>}
      {hold && <>{(!bare || deposit > 0) && ' · '}held until {formatDateTime(hold)}</>}
    </>
  );
}

function BookingsInner() {
  const { property, can } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const propertyId = property?.id;
  const bookingId = params.get('booking');
  const statusParam = params.get('status') ?? '';
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(params.get('new') === '1');

  useEffect(() => {
    setStatus(statusParam);
    setPage(1);
  }, [statusParam]);

  useEffect(() => {
    if (params.get('new') === '1') setCreating(true);
  }, [params]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setError('');
    const q = new URLSearchParams({ page: String(page), limit: '20' });
    if (query) q.set('search', query);
    if (status) q.set('status', status);
    if (source) q.set('source', source);
    try {
      const res = await api.get<{ data: Booking[]; meta: Meta }>(`/properties/${propertyId}/bookings?${q}`);
      setRows(res.data ?? []);
      setMeta(res.meta ?? { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setRows(null);
      setError(errorText(err, "Bookings didn't load."));
    }
  }, [propertyId, page, query, status, source]);

  useEffect(() => { void load(); }, [load]);

  const closeCreate = () => {
    setCreating(false);
    if (params.get('new')) router.replace('/dashboard/bookings');
  };

  const filtered = !!(query || status || source);
  const newButton = can('bookings:manage') && <Button icon={<Plus size={18} aria-hidden />} onClick={() => setCreating(true)}>New booking</Button>;

  const importLink = can('bookings:manage') && can('payments:manage') && (
    <LinkButton href="/dashboard/bookings/import" variant="secondary" icon={<Upload size={18} aria-hidden />}>Import bookings</LinkButton>
  );

  if (bookingId) {
    return <BookingDetail bookingId={bookingId} onBack={() => router.push('/dashboard/bookings')} onListChanged={() => void load()} />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Bookings" description="Find a stay by the guest’s name or the booking reference." actions={<>{importLink}{newButton}</>} />

      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
        <Field label="Search">
          <div className="relative">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input type="search" placeholder="Guest name or reference" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); setRows(null); }}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{statusName(s)}</option>)}
          </Select>
        </Field>
        <Field label="Source">
          <Select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); setRows(null); }}>
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
      </div>

      <Panel flush>
        <DataList
          label="Bookings"
          rows={rows}
          rowKey={(b) => b.id}
          loading={!rows && !error}
          error={error}
          onRetry={load}
          href={(b) => `/dashboard/bookings?booking=${b.id}`}
          openLabel={(b) => `Open booking ${b.reference_number} for ${guestName(b)}`}
          empty={
            filtered
              ? { title: 'No bookings match', body: 'Try a different name, status or source.' }
              : { title: 'No bookings yet', body: 'Bookings appear here once a guest accepts a quote, books online or you add one.', action: newButton || undefined }
          }
          columns={[
            { key: 'guest', header: 'Guest', cell: (b) => guestName(b) },
            { key: 'ref', header: 'Reference', cell: (b) => b.reference_number },
            { key: 'room', header: 'Room', wideOnly: true, cell: (b) => b.room?.name ?? '–' },
            { key: 'dates', header: 'Stay', cell: (b) => `${formatDate(b.check_in.slice(0, 10))} to ${formatDate(b.check_out.slice(0, 10))}` },
            { key: 'source', header: 'Source', wideOnly: true, cell: (b) => sourceLabel(b.source) },
            {
              key: 'status',
              header: 'Status',
              cell: (b) => (
                <span className="block">
                  <Status value={b.status} />
                  {b.status === 'pending' && <span className="mt-1 block text-xs text-muted"><Pending b={b} bare /></span>}
                </span>
              ),
            },
            { key: 'total', header: 'Total', align: 'right', cell: (b) => <Money amount={b.total_price} currency={b.currency} /> },
          ]}
          phone={(b) => ({
            title: guestName(b),
            aside: <Status value={b.status} />,
            detail: (
              <>
                {formatDate(b.check_in.slice(0, 10))} to {formatDate(b.check_out.slice(0, 10))}
                {b.room && ` · ${b.room.name}`}
                <br />
                {b.reference_number} · <Money amount={b.total_price} currency={b.currency} />
                <Pending b={b} />
              </>
            ),
          })}
        />
        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm md:px-5">
            <span className="text-muted">Page {meta.page} of {meta.totalPages}, {meta.total} bookings</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => { setRows(null); setPage(page - 1); }}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page >= meta.totalPages} onClick={() => { setRows(null); setPage(page + 1); }}>Next</Button>
            </div>
          </div>
        )}
      </Panel>

      <BookingFormDialog
        open={creating}
        onClose={closeCreate}
        onCreated={(id) => {
          setCreating(false);
          router.replace(`/dashboard/bookings?booking=${id}`);
        }}
      />
    </div>
  );
}

export default function BookingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <BookingsInner />
    </Suspense>
  );
}
