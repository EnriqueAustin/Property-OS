'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { addDays, todayYmd } from '../../lib/dates';
import { formatDate } from '../../lib/format';
import { Button, EmptyState, ErrorState, Input, LinkButton, PageHeader, Panel, SkeletonRows, cx } from '../../components/ui';
import { useFlash } from '../_catalog/flash';
import { useLoad } from '../_catalog/use-load';
import { BookingPeek, ClosedNightDialog, FreeNightDialog } from './dialogs';
import type { CalendarBooking, CalendarRoom } from './types';
import { isClosed } from './types';

const NIGHTS = 14;
const REACH = 60;
const HIDDEN = ['cancelled', 'no_show'];

const BAR: Record<string, string> = {
  pending: 'border border-dashed border-attention bg-attention-soft text-attention-ink',
  confirmed: 'bg-primary text-on-primary',
  checked_in: 'bg-info text-on-primary',
  checked_out: 'border border-border bg-sunken text-muted',
};

const KEY = [
  ['pending', 'Awaiting deposit'],
  ['confirmed', 'Confirmed'],
  ['checked_in', 'In house'],
  ['checked_out', 'Checked out'],
] as const;

type Open =
  | { kind: 'free'; room: CalendarRoom; date: string }
  | { kind: 'closed'; room: CalendarRoom; date: string; from: string; to: string }
  | { kind: 'booking'; booking: CalendarBooking; room: string };

const part = (ymd: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-ZA', { ...options, timeZone: 'UTC' });

/** The API only returns stays that fall wholly inside the range, so ask well past both edges of the screen. */
async function bookingsAround(propertyId: string, start: string, end: string): Promise<CalendarBooking[]> {
  const all: CalendarBooking[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const res = await api.get<{ data: CalendarBooking[]; meta: { totalPages: number } }>(
      `/properties/${propertyId}/bookings?startDate=${addDays(start, -REACH)}&endDate=${addDays(end, REACH)}&limit=100&page=${page}`,
    );
    all.push(...res.data);
    pages = res.meta.totalPages;
  }
  return all;
}

export default function CalendarPage() {
  const { can } = useAuth();
  const canAct = can('bookings:manage') || can('frontdesk:manage');
  const today = todayYmd();
  const [start, setStart] = useState(() => addDays(today, -1));
  const [open, setOpen] = useState<Open | null>(null);
  const { show, notice } = useFlash();
  const dates = useMemo(() => Array.from({ length: NIGHTS }, (_, i) => addDays(start, i)), [start]);
  const end = addDays(start, NIGHTS);

  const { data, error, loading, reload, retry } = useLoad(async (id) => {
    const [rooms, bookings] = await Promise.all([
      api.get<{ rooms: CalendarRoom[] }>(`/properties/${id}/availability?startDate=${start}&endDate=${dates[NIGHTS - 1]}`),
      bookingsAround(id, start, end),
    ]);
    return {
      from: start,
      rooms: rooms.rooms ?? [],
      bookings: bookings.filter((b) => !HIDDEN.includes(b.status) && b.check_out > start && b.check_in < end),
    };
  });

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const done = (message: string) => {
    setOpen(null);
    show(message);
    void reload();
  };

  const groups = useMemo(() => {
    const map = new Map<string, CalendarRoom[]>();
    for (const room of data?.rooms ?? []) {
      const name = room.room_type?.name ?? 'Other rooms';
      map.set(name, [...(map.get(name) ?? []), room]);
    }
    return [...map];
  }, [data]);

  const column = (ymd: string) => Math.round((Date.parse(ymd) - Date.parse(start)) / 86_400_000);
  const stale = data?.from !== start;

  const renderRoom = (room: CalendarRoom) => {
    const stays = data!.bookings.filter((b) => b.room_id === room.id);
    const statusOn = new Map(room.days.map((d) => [d.date, d.status]));
    const closedOn = (d: string) => isClosed(statusOn.get(d) ?? '');
    return (
      <div key={room.id} role="row" className="relative grid h-12 grid-cols-subgrid border-t border-border" style={{ gridColumn: '1 / -1' }}>
        <div role="rowheader" className="sticky left-0 z-20 flex items-center border-r border-border bg-surface px-3 text-sm font-medium leading-tight">
          {room.name}
        </div>
        {dates.map((d, i) => {
          const taken = stays.some((b) => b.check_in <= d && b.check_out > d);
          const closed = !taken && closedOn(d);
          const label = `${room.name}, ${formatDate(d)}, ${taken ? 'booked' : closed ? 'closed' : 'free'}`;
          const cell = cx('row-start-1 border-l border-border/60', d === today && 'bg-primary-soft', closed && 'bg-sunken');
          const style = { gridColumn: i + 2 };
          if (taken || (!closed && (!canAct || d < today))) return <div key={d} role="cell" aria-label={label} className={cell} style={style} />;
          return (
            <div key={d} role="cell" className={cell} style={style}>
              <button
                type="button"
                aria-label={label}
                className={cx('size-full text-xs text-muted', closed ? 'hover:text-ink' : 'hover:bg-primary-soft')}
                onClick={() => {
                  if (!closed) return setOpen({ kind: 'free', room, date: d });
                  let from = d;
                  let to = d;
                  while (closedOn(addDays(from, -1))) from = addDays(from, -1);
                  while (closedOn(addDays(to, 1))) to = addDays(to, 1);
                  setOpen({ kind: 'closed', room, date: d, from, to });
                }}
              >
                {closed && 'Closed'}
              </button>
            </div>
          );
        })}
        {stays.map((b) => {
          const from = Math.max(column(b.check_in), 0);
          const to = Math.min(column(b.check_out), NIGHTS);
          const name = `${b.guest?.first_name ?? 'Guest'} ${b.guest?.last_name ?? ''}`.trim();
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setOpen({ kind: 'booking', booking: b, room: room.name })}
              aria-label={`${name}, ${room.name}, ${formatDate(b.check_in)} to ${formatDate(b.check_out)}`}
              className={cx('z-10 row-start-1 my-0.5 mx-px min-w-0 truncate rounded px-2 text-left text-sm font-medium', BAR[b.status] ?? BAR.confirmed)}
              style={{ gridColumn: `${from + 2} / ${to + 2}` }}
            >
              {name}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title="Calendar"
        description={canAct ? 'Choose a free night to book a guest or close the room.' : undefined}
        actions={
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" onClick={() => setStart(addDays(today, -1))}>Today</Button>
            <Button variant="secondary" aria-label="A week earlier" onClick={() => setStart(addDays(start, -7))} icon={<ChevronLeft size={18} aria-hidden />} />
            <Input type="date" aria-label="Show from" className="!w-36" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
            <Button variant="secondary" aria-label="A week later" onClick={() => setStart(addDays(start, 7))} icon={<ChevronRight size={18} aria-hidden />} />
          </div>
        }
      />
      {notice}
      <Panel flush className="overflow-hidden">
        {error ? (
          <ErrorState message={error} onRetry={retry} />
        ) : loading || !data || stale ? (
          <SkeletonRows rows={8} />
        ) : data.rooms.length === 0 ? (
          <EmptyState title="No rooms yet" action={<LinkButton href="/dashboard/rooms">Add rooms</LinkButton>}>
            The calendar fills in once your rooms are set up.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} aria-label="Room calendar, scrolls sideways">
            <div role="table" aria-label="Bookings by room and night" className="grid min-w-[53rem]" style={{ gridTemplateColumns: `7.5rem repeat(${NIGHTS}, minmax(3.25rem, 1fr))` }}>
              <div role="row" className="grid grid-cols-subgrid" style={{ gridColumn: '1 / -1' }}>
                <div role="columnheader" className="sticky left-0 z-20 border-r border-border bg-surface px-3 py-2 text-sm text-muted">Room</div>
                {dates.map((d, i) => (
                  <div key={d} role="columnheader" aria-current={d === today ? 'date' : undefined} className={cx('border-l border-border/60 py-2 text-center text-xs leading-tight', d === today ? 'bg-primary-soft font-semibold text-primary' : 'text-muted')}>
                    {part(d, { weekday: 'short' })}
                    <span className="tabular block text-sm text-ink">
                      {part(d, { day: 'numeric' })}
                      {(i === 0 || d.endsWith('-01')) && ` ${part(d, { month: 'short' })}`}
                    </span>
                  </div>
                ))}
              </div>
              {groups.map(([name, rooms]) => (
                <Fragment key={name}>
                  <div className="border-t border-border bg-sunken text-xs text-muted" style={{ gridColumn: '1 / -1' }}>
                    <span className="sticky left-0 inline-block px-3 py-1">{name}</span>
                  </div>
                  {rooms.map(renderRoom)}
                </Fragment>
              ))}
            </div>
          </div>
        )}
      </Panel>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
        {KEY.map(([status, label]) => (
          <li key={status} className="flex items-center gap-2">
            <span aria-hidden className={cx('size-4 rounded', BAR[status])} />
            {label}
          </li>
        ))}
      </ul>

      {open?.kind === 'free' && <FreeNightDialog room={open.room} date={open.date} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'closed' && (
        <ClosedNightDialog room={open.room} date={open.date} from={open.from} to={open.to} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open?.kind === 'booking' && <BookingPeek booking={open.booking} room={open.room} onClose={() => setOpen(null)} />}
    </>
  );
}
