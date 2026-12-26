'use client';

import { useMemo, useState } from 'react';
import { Button, EmptyState, ErrorState, Field, Input, Notice, PageHeader, Panel, SkeletonRows } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { addDays, nightsBetween, todayYmd } from '../../lib/dates';
import { formatDate } from '../../lib/format';
import { plural } from '../_catalog/text';
import { errorText, useLoad } from '../_catalog/use-load';
import { NightsGrid } from './grid';
import type { AvailabilityRoom, BulkResult } from './types';

const WINDOW = 14;

const ACTIONS = [
  { value: 'blocked', label: 'Close rooms', hint: 'Stop guests booking them, for owner use or a quiet spell.' },
  { value: 'maintenance', label: 'Repairs', hint: 'Take them out of sale while something is fixed.' },
  { value: 'available', label: 'Reopen or set a price', hint: 'Opens any closed nights in the range, and can set a nightly price.' },
] as const;

function nextWeekend(from: string): [string, string] {
  const dow = new Date(`${from}T00:00:00Z`).getUTCDay();
  const toFriday = dow === 6 ? -1 : dow === 0 ? -2 : (5 - dow + 7) % 7;
  const friday = addDays(from, toFriday);
  return [friday < from ? from : friday, addDays(friday, 2)];
}

export default function AvailabilityPage() {
  const { can } = useAuth();
  const canManage = can('inventory:manage');
  const today = todayYmd();
  const dates = useMemo(() => Array.from({ length: WINDOW }, (_, i) => addDays(today, i)), [today]);
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) => {
    const res = await api.get<{ rooms: AvailabilityRoom[] }>(`/properties/${id}/availability?startDate=${dates[0]}&endDate=${dates[WINDOW - 1]}`);
    return res.rooms ?? [];
  });

  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [action, setAction] = useState<(typeof ACTIONS)[number]['value']>('blocked');
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);

  const rooms = useMemo(() => data ?? [], [data]);
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; rooms: AvailabilityRoom[] }>();
    for (const r of rooms) {
      const key = r.room_type?.id ?? 'none';
      const group = map.get(key) ?? { name: r.room_type?.name ?? 'Other rooms', rooms: [] };
      group.rooms.push(r);
      map.set(key, group);
    }
    return [...map.values()];
  }, [rooms]);

  const toggle = (ids: string[], on: boolean) =>
    setRoomIds((cur) => (on ? [...new Set([...cur, ...ids])] : cur.filter((id) => !ids.includes(id))));
  const pick = (a: string, b: string) => {
    setFrom(a);
    setTo(b);
  };

  const nights = from && to && to >= from ? nightsBetween(from, to) + 1 : 0;
  const ready = roomIds.length > 0 && nights > 0;
  const closing = action !== 'available';
  const summary = ready
    ? `${closing ? (action === 'blocked' ? 'Close' : 'Take out for repairs:') : 'Reopen'} ${plural(roomIds.length, 'room')} for ${plural(nights, 'night')}, ${formatDate(from)} to ${formatDate(to)}${!closing && price ? `, at ${price} rand a night` : ''}.`
    : 'Choose rooms and dates to continue.';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId || !ready) return;
    setSaving(true);
    setFormError('');
    setResult(null);
    const payload: Record<string, unknown> = { room_ids: roomIds, start_date: from, end_date: to, status: action };
    if (!closing && price) payload.price_override = Number(price);
    if (closing && reason.trim()) payload.reason = reason.trim();
    try {
      setResult(await api.post<BulkResult>(`/properties/${propertyId}/availability/bulk-update`, payload));
      void reload();
    } catch (err) {
      setFormError(errorText(err, 'The nights were not updated.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Availability" description="See the next two weeks, then close rooms, reopen them or set a price for a run of nights." />
      {error && !data ? (
        <Panel><ErrorState message={error} onRetry={retry} /></Panel>
      ) : loading || !data ? (
        <Panel flush><SkeletonRows rows={4} /></Panel>
      ) : rooms.length === 0 ? (
        <Panel><EmptyState title="No rooms to manage yet">Add a room on the Rooms page first. Then you can close or price its nights here.</EmptyState></Panel>
      ) : (
        <>
          <Panel flush title="Next 14 nights" description={`${formatDate(dates[0]!)} to ${formatDate(dates[WINDOW - 1]!)}`}>
            <NightsGrid rooms={rooms} dates={dates} />
          </Panel>
          {canManage ? (
            <Panel title="Change nights">
              <form onSubmit={submit} className="space-y-6">
                {formError && <Notice tone="critical">{formError}</Notice>}
                {result && (
                  <Notice tone={result.skipped_count > 0 ? 'attention' : 'positive'}>
                    {plural(result.updated, 'night')} updated.
                    {result.skipped_count > 0 && ` ${plural(result.skipped_count, 'night')} left alone because a booking holds them. Change or cancel the booking first.`}
                  </Notice>
                )}
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">What do you want to do?</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {ACTIONS.map((a) => (
                      <label key={a.value} className={`flex min-h-11 cursor-pointer flex-col rounded-md border p-3 text-sm ${action === a.value ? 'border-primary bg-primary-soft' : 'border-control bg-surface'}`}>
                        <input type="radio" name="action" value={a.value} checked={action === a.value} onChange={() => setAction(a.value)} className="sr-only" />
                        <span className="font-medium">{a.label}</span>
                        <span className="mt-0.5 text-muted">{a.hint}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Which rooms? <span className="font-normal text-muted">({roomIds.length} chosen)</span></legend>
                  <div className="space-y-3">
                    {groups.map((g) => {
                      const ids = g.rooms.map((r) => r.id);
                      const all = ids.every((id) => roomIds.includes(id));
                      return (
                        <div key={g.name}>
                          <div className="mb-1.5 flex items-center justify-between gap-3">
                            <p className="text-sm text-muted">{g.name}</p>
                            <button type="button" onClick={() => toggle(ids, !all)} className="min-h-11 px-2 text-sm font-medium text-primary hover:underline">
                              {all ? 'Clear' : g.rooms.length > 1 ? 'Choose all' : 'Choose'}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {g.rooms.map((r) => {
                              const on = roomIds.includes(r.id);
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() => toggle([r.id], !on)}
                                  className={`min-h-11 rounded-md border px-4 text-sm font-medium ${on ? 'border-primary bg-primary text-on-primary' : 'border-control bg-surface hover:bg-sunken'}`}
                                >
                                  {r.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Which nights?</legend>
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => pick(today, today)}>Tonight</Button>
                    <Button variant="secondary" size="sm" onClick={() => pick(...nextWeekend(today))}>This weekend</Button>
                    <Button variant="secondary" size="sm" onClick={() => pick(today, addDays(today, 6))}>Next 7 nights</Button>
                    <Button variant="secondary" size="sm" onClick={() => pick(today, addDays(today, 29))}>Next 30 nights</Button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="First night"><Input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} required /></Field>
                    <Field label="Last night" error={from && to && to < from ? 'This is before the first night.' : undefined}>
                      <Input type="date" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} required />
                    </Field>
                  </div>
                </fieldset>
                {closing ? (
                  <Field label="Reason" optional hint="Only your team sees this.">
                    <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} placeholder="Owner stay, new geyser" />
                  </Field>
                ) : (
                  <Field label="Price per night (rand)" optional hint="Leave empty to keep each night's current price.">
                    <Input type="number" inputMode="decimal" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </Field>
                )}
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-sm" aria-live="polite">{summary}</p>
                  {closing && <p className="text-sm text-muted">Nights that already have a booking stay as they are.</p>}
                  <Button type="submit" loading={saving} disabled={!ready} className="w-full sm:w-auto">
                    {closing ? (action === 'blocked' ? 'Close these nights' : 'Take out for repairs') : 'Reopen these nights'}
                  </Button>
                </div>
              </form>
            </Panel>
          ) : (
            <Notice tone="info">You can see availability but not change it. Ask the owner if a night needs closing.</Notice>
          )}
        </>
      )}
    </div>
  );
}
