'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { Button, DataList, Field, Input, Money, Notice, PageHeader, Panel, Skeleton, Status, cx } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatDate } from '../../lib/format';
import { EnquiryFormDialog } from './enquiry-form-dialog';
import { STATUSES, STATUS_LABEL, channelLabel, errorText } from './types';
import type { EnquiryListItem, EnquiryStatus, ListMeta } from './types';
import { useRoomTypes } from './use-room-types';

type Filter = 'all' | 'due' | EnquiryStatus;

const EMPTY_META: ListMeta = {
  page: 1,
  limit: 20,
  total: 0,
  totalPages: 1,
  counts: { new: 0, quoted: 0, accepted: 0, booked: 0, lost: 0 },
  followUpsDue: 0,
};

function filterFromParams(params: URLSearchParams): Filter {
  if (params.get('followUp') === 'due') return 'due';
  const status = params.get('status');
  return STATUSES.includes(status as EnquiryStatus) ? (status as EnquiryStatus) : 'all';
}

function stayText(e: EnquiryListItem) {
  if (!e.checkIn || !e.checkOut) return 'Dates not given';
  return `${formatDate(e.checkIn)} to ${formatDate(e.checkOut)}`;
}

function EnquiriesPageInner() {
  const { property } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const propertyId = property?.id;
  const paramKey = `status=${params.get('status') ?? ''}&followUp=${params.get('followUp') ?? ''}`;
  const { roomTypes, error: roomTypesError } = useRoomTypes(propertyId);
  const [rows, setRows] = useState<EnquiryListItem[] | null>(null);
  const [meta, setMeta] = useState<ListMeta>(EMPTY_META);
  const [filter, setFilter] = useState<Filter>(() => filterFromParams(params));
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setFilter(filterFromParams(new URLSearchParams(paramKey)));
    setPage(1);
  }, [paramKey]);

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
    if (filter === 'due') q.set('followUp', 'due');
    else if (filter !== 'all') q.set('status', filter);
    if (query) q.set('search', query);
    try {
      const res = await api.get<{ data: EnquiryListItem[]; meta: ListMeta }>(`/properties/${propertyId}/enquiries?${q}`);
      setRows(res.data ?? []);
      setMeta(res.meta ?? EMPTY_META);
    } catch (err) {
      setRows(null);
      setError(errorText(err, "Enquiries didn't load."));
    }
  }, [propertyId, page, filter, query]);

  useEffect(() => { void load(); }, [load]);

  // Due follow-ups float to the top of the page; the server order holds inside each group.
  const ordered = useMemo(() => rows && [...rows.filter((r) => r.followUpDue), ...rows.filter((r) => !r.followUpDue)], [rows]);

  const choose = (next: Filter) => {
    setFilter(next);
    setPage(1);
    setRows(null);
  };

  const totalAll = STATUSES.reduce((sum, s) => sum + meta.counts[s], 0);
  const tabs: { value: Filter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: totalAll },
    ...STATUSES.map((s) => ({ value: s as Filter, label: STATUS_LABEL[s], count: meta.counts[s] })),
    { value: 'due', label: 'Follow-up due', count: meta.followUpsDue },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Enquiries"
        description="Every guest who asked, from the first message to a booked stay."
        actions={<Button icon={<Plus size={18} aria-hidden />} onClick={() => setCreating(true)}>New enquiry</Button>}
      />

      {meta.followUpsDue > 0 && filter !== 'due' && (
        <Notice tone="attention" action={<Button size="sm" variant="secondary" onClick={() => choose('due')}>Show them</Button>}>
          {meta.followUpsDue === 1 ? '1 enquiry needs a follow-up.' : `${meta.followUpsDue} enquiries need a follow-up.`}
        </Notice>
      )}

      <div className="space-y-3">
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <FilterChip key={t.value} active={filter === t.value} onClick={() => choose(t.value)}>
              {t.label} <span className="tabular opacity-80">{t.count}</span>
            </FilterChip>
          ))}
        </div>
        <Field label="Search" className="max-w-md">
          <div className="relative">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input type="search" placeholder="Guest name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
        </Field>
      </div>

      <Panel flush>
        <DataList
          label="Enquiries"
          rows={ordered}
          rowKey={(e) => e.id}
          loading={!ordered && !error}
          error={error}
          onRetry={load}
          href={(e) => `/dashboard/enquiries/${e.id}`}
          openLabel={(e) => `Open enquiry from ${e.guestName}`}
          empty={
            query || filter !== 'all'
              ? { title: 'No enquiries match', body: 'Try another status or a different search.' }
              : {
                  title: 'No enquiries yet',
                  body: 'Add one when someone phones, messages or walks in, then send them a quote.',
                  action: <Button onClick={() => setCreating(true)}>New enquiry</Button>,
                }
          }
          columns={[
            { key: 'guest', header: 'Guest', cell: (e) => e.guestName },
            { key: 'via', header: 'Came via', wideOnly: true, cell: (e) => channelLabel(e.channel) },
            { key: 'stay', header: 'Stay', cell: stayText },
            { key: 'room', header: 'Room type', wideOnly: true, cell: (e) => e.roomType?.name ?? '–' },
            { key: 'status', header: 'Status', cell: (e) => <RowStatus e={e} /> },
            { key: 'quote', header: 'Quote', align: 'right', cell: (e) => (e.latestQuote ? <Money amount={e.latestQuote.total} currency={e.latestQuote.currency} /> : '–') },
            { key: 'follow', header: 'Follow up', cell: (e) => (e.followUpOn ? formatDate(e.followUpOn) : '–') },
          ]}
          phone={(e) => ({
            title: e.guestName,
            aside: <RowStatus e={e} />,
            detail: (
              <>
                {stayText(e)}
                <br />
                {channelLabel(e.channel)}
                {e.roomType && ` · ${e.roomType.name}`}
                {e.latestQuote && <> · Quoted <Money amount={e.latestQuote.total} currency={e.latestQuote.currency} /></>}
              </>
            ),
          })}
        />
        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm md:px-5">
            <span className="text-muted">Page {meta.page} of {meta.totalPages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => { setRows(null); setPage(page - 1); }}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page >= meta.totalPages} onClick={() => { setRows(null); setPage(page + 1); }}>Next</Button>
            </div>
          </div>
        )}
      </Panel>

      <EnquiryFormDialog
        open={creating}
        onClose={() => setCreating(false)}
        roomTypes={roomTypes}
        roomTypesError={roomTypesError}
        onSaved={(saved) => router.push(`/dashboard/enquiries/${saved.id}`)}
      />
    </div>
  );
}

export default function EnquiriesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <EnquiriesPageInner />
    </Suspense>
  );
}

function RowStatus({ e }: { e: EnquiryListItem }) {
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {e.followUpDue && <Status value="follow_up" label="Follow up" tone="attention" />}
      <Status value={e.status} />
    </span>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'min-h-11 rounded-md border px-3 text-sm font-medium transition-colors md:min-h-9',
        active ? 'border-primary bg-primary-soft text-primary' : 'border-control bg-surface text-ink hover:bg-sunken',
      )}
    >
      {children}
    </button>
  );
}
