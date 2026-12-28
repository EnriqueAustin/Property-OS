'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Search } from 'lucide-react';
import { Button, DataList, Dialog, Field, Input, LinkButton, Money, Notice, PageHeader, Panel, Skeleton, Status, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatDate } from '../../lib/format';
import { API_URL } from '../../lib/api-url';
import { errorText } from '../_catalog/use-load';
import { EraseGuestForm, GuestDataRequests } from './guest-data-requests';

interface Guest {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  country: string | null;
  notes?: string | null;
  stayCount: number;
  isRepeatGuest: boolean;
  totalSpent: number;
}

interface GuestBooking {
  id: string;
  referenceNumber: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  totalPrice: number;
  status: string;
  roomName?: string;
  roomType?: string;
}

interface GuestDetail extends Pick<Guest, 'id' | 'first_name' | 'last_name' | 'email' | 'phone' | 'country' | 'notes'> {
  bookings: GuestBooking[];
}

interface Meta {
  page: number;
  totalPages: number;
  total: number;
}

const fullName = (g: Pick<Guest, 'first_name' | 'last_name'>) => `${g.first_name} ${g.last_name}`.trim();
const stays = (n: number) => `${n} ${n === 1 ? 'stay' : 'stays'}`;

export default function GuestsPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const [rows, setRows] = useState<Guest[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Guest | null>(null);
  const [erasedNotice, setErasedNotice] = useState('');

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
    try {
      const res = await api.get<{ data: Guest[]; meta: Meta }>(`/properties/${propertyId}/guests?${q}`);
      setRows(res.data ?? []);
      setMeta(res.meta ?? { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setRows(null);
      setError(errorText(err, "Guests didn't load."));
    }
  }, [propertyId, page, query]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Guests"
        description={`${meta.total} ${meta.total === 1 ? 'guest' : 'guests'} on file. A repeat guest has stayed twice or more.`}
        actions={
          propertyId && (
            <LinkButton variant="secondary" icon={<Download size={16} aria-hidden />} href={`${API_URL}/properties/${propertyId}/guests/export/marketing`} target="_blank" rel="noopener noreferrer">
              Marketing list (CSV)
            </LinkButton>
          )
        }
      />

      {erasedNotice && <Notice tone="positive">{erasedNotice}</Notice>}

      <Field label="Search" className="max-w-md">
        <div className="relative">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input type="search" placeholder="Name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
      </Field>

      <Panel flush>
        <DataList
          label="Guests"
          rows={rows}
          rowKey={(g) => g.id}
          loading={!rows && !error}
          error={error}
          onRetry={load}
          onOpen={(g) => { setErasedNotice(''); setOpen(g); }}
          openLabel={(g) => `Open ${fullName(g)}`}
          empty={query ? { title: 'No guests match', body: 'Try a different name, email or phone number.' } : { title: 'No guests yet', body: 'Guests are added when you make a booking.' }}
          columns={[
            { key: 'name', header: 'Guest', cell: (g) => <>{fullName(g)}{g.isRepeatGuest && <> <Status value="repeat" label="Repeat guest" tone="positive" /></>}</> },
            { key: 'phone', header: 'Phone', cell: (g) => g.phone || '–' },
            { key: 'email', header: 'Email', wideOnly: true, cell: (g) => g.email || '–' },
            { key: 'country', header: 'Country', wideOnly: true, cell: (g) => g.country || '–' },
            { key: 'stays', header: 'Stays', align: 'right', cell: (g) => g.stayCount },
            { key: 'spent', header: 'Booked in total', align: 'right', cell: (g) => <Money amount={g.totalSpent} /> },
          ]}
          phone={(g) => ({
            title: fullName(g),
            aside: g.isRepeatGuest ? <Status value="repeat" label="Repeat guest" tone="positive" /> : undefined,
            detail: (
              <>
                {g.phone || g.email || 'No contact details'}
                <br />
                {stays(g.stayCount)} · <Money amount={g.totalSpent} /> booked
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

      {open && propertyId && (
        <GuestDialog
          propertyId={propertyId}
          summary={open}
          canEdit={can('guests:manage')}
          canHandleData={can('data:export')}
          onClose={() => setOpen(null)}
          onSaved={() => void load()}
          onErased={() => {
            setOpen(null);
            setErasedNotice("The guest's personal details were erased.");
            void load();
          }}
        />
      )}
    </div>
  );
}

interface GuestDialogProps {
  propertyId: string;
  /** The row they were opened from, which has the totals. */
  summary: Guest;
  canEdit: boolean;
  canHandleData: boolean;
  onClose: () => void;
  onSaved: () => void;
  onErased: () => void;
}

function GuestDialog({ propertyId, summary, canEdit, canHandleData, onClose, onSaved, onErased }: GuestDialogProps) {
  const guestId = summary.id;
  const [guest, setGuest] = useState<GuestDetail | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [form, setForm] = useState({ first_name: '', last_name: '', email: '', phone: '', country: '', notes: '' });
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const g = await api.get<GuestDetail>(`/properties/${propertyId}/guests/${guestId}`);
      setGuest(g);
      setForm({ first_name: g.first_name, last_name: g.last_name, email: g.email ?? '', phone: g.phone ?? '', country: g.country ?? '', notes: g.notes ?? '' });
    } catch (err) {
      setError(errorText(err, "This guest didn't load."));
    }
  }, [propertyId, guestId]);

  useEffect(() => { void load(); }, [load]);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveError('');
    // Blank optional fields are left out: the API rejects an empty email and has no way to clear the others.
    const keep = (v: string) => v.trim() || undefined;
    try {
      await api.patch(`/properties/${propertyId}/guests/${guestId}`, {
        first_name: keep(form.first_name),
        last_name: keep(form.last_name),
        email: keep(form.email),
        phone: keep(form.phone),
        country: keep(form.country),
        notes: form.notes,
      });
      setEditing(false);
      onSaved();
      await load();
    } catch (err) {
      setSaveError(errorText(err, "The guest wasn't saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={!guest ? 'Guest' : erasing ? `Erase ${fullName(guest)}'s data?` : fullName(guest)} wide>
      {error ? (
        <Notice tone="critical" action={<Button size="sm" variant="secondary" onClick={load}>Try again</Button>}>{error}</Notice>
      ) : !guest ? (
        <div role="status" aria-label="Loading" className="space-y-3"><Skeleton className="h-6 w-1/2" /><Skeleton className="h-24 w-full" /></div>
      ) : erasing ? (
        <EraseGuestForm propertyId={propertyId} guest={guest} onCancel={() => setErasing(false)} onErased={onErased} />
      ) : editing ? (
        <form onSubmit={save} noValidate className="space-y-4">
          {saveError && <Notice tone="critical">{saveError}</Notice>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name"><Input value={form.first_name} onChange={set('first_name')} /></Field>
            <Field label="Last name"><Input value={form.last_name} onChange={set('last_name')} /></Field>
            <Field label="Phone" optional><Input type="tel" value={form.phone} onChange={set('phone')} /></Field>
            <Field label="Email" optional><Input type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Country" optional className="sm:col-span-2"><Input value={form.country} onChange={set('country')} /></Field>
            <Field label="Notes" optional className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} /></Field>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save guest</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="space-y-1 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              {summary.isRepeatGuest && <Status value="repeat" label="Repeat guest" tone="positive" />}
              <span>{stays(summary.stayCount)}, <Money amount={summary.totalSpent} /> booked in total</span>
            </p>
            {guest.phone && <p><a className="inline-flex min-h-11 items-center text-primary underline" href={`tel:${guest.phone}`}>{guest.phone}</a></p>}
            {guest.email && <p><a className="inline-flex min-h-11 items-center break-all text-primary underline" href={`mailto:${guest.email}`}>{guest.email}</a></p>}
            {guest.country && <p className="text-muted">{guest.country}</p>}
            {guest.notes && <p className="whitespace-pre-wrap">{guest.notes}</p>}
            {canEdit && <Button variant="secondary" onClick={() => setEditing(true)}>Edit details</Button>}
          </div>
          <div>
            <h3 className="mb-2 text-base font-semibold">Bookings</h3>
            {guest.bookings.length === 0 ? (
              <p className="text-sm text-muted">No bookings yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {guest.bookings.map((b) => (
                  <li key={b.id}>
                    <Link href={`/dashboard/bookings?booking=${b.id}`} className="block min-h-11 px-3 py-2.5 text-sm active:bg-sunken">
                      <span className="flex items-start justify-between gap-3">
                        <span className="font-medium">{formatDate(b.checkIn.slice(0, 10))} to {formatDate(b.checkOut.slice(0, 10))}</span>
                        <Status value={b.status} />
                      </span>
                      <span className="mt-0.5 block text-muted">
                        {b.referenceNumber}{b.roomName && ` · ${b.roomName}`} · <Money amount={b.totalPrice} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canHandleData && <GuestDataRequests propertyId={propertyId} guest={guest} onErase={() => setErasing(true)} />}
        </div>
      )}
    </Dialog>
  );
}
