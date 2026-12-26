'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Phone } from 'lucide-react';
import { useAuth } from '../lib/auth-context';
import { api } from '../lib/api';
import { formatDateLong, formatTime } from '../lib/format';
import { Button, EmptyState, ErrorState, Money, PageHeader, Panel, SkeletonRows, Status, cx } from '../components/ui';
import { useFlash } from './_catalog/flash';
import { plural } from './_catalog/text';
import { useLoad } from './_catalog/use-load';
import { CheckInDialog, CheckOutDialog } from './_desk/stay-dialogs';
import type { DeskStay } from './_desk/stay-dialogs';

interface TodayStay {
  bookingId: string;
  reference: string;
  guestName: string;
  guestPhone: string | null;
  roomName: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  status: string;
  balanceDue: number | null;
  depositDue: number | null;
  onlineCheckInCompleted: boolean;
  expectedArrivalTime: string | null;
  roomReady: boolean;
}

interface TodayData {
  revenue: { amount: number; periodStart: string } | null;
  today: { date: string; arrivals: TodayStay[]; departures: TodayStay[]; inHouse: TodayStay[] };
  next7: { date: string; occupied: number; totalRooms: number }[];
  attention: { pendingDeposits: number; unpaidInHouse: number; roomsToClean: number };
}

interface EnquiryMeta {
  counts: Record<string, number>;
  followUpsDue: number;
}

const toDesk = (s: TodayStay): DeskStay => ({
  id: s.bookingId,
  guestName: s.guestName,
  room: s.roomName,
  balance: s.balanceDue,
  roomReady: s.roomReady,
  idOnFile: s.onlineCheckInCompleted,
});

const weekday = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-ZA', { weekday: 'short', timeZone: 'UTC' });

export default function TodayPage() {
  const router = useRouter();
  const { can, permissionsLoading, property } = useAuth();
  const { data, error, loading, reload, retry } = useLoad((id) => api.get<TodayData>(`/properties/${id}/dashboard`));
  const { show, notice } = useFlash();
  const [enquiries, setEnquiries] = useState<EnquiryMeta | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'in' | 'out'; stay: TodayStay } | null>(null);

  const cleansOnly = !permissionsLoading && can('housekeeping:view') && !can('frontdesk:view') && !can('bookings:manage');
  useEffect(() => {
    if (cleansOnly) router.replace('/dashboard/housekeeping');
  }, [cleansOnly, router]);

  const seesEnquiries = !permissionsLoading && can('bookings:manage') && can('guests:view');
  useEffect(() => {
    if (!property || !seesEnquiries) return;
    api
      .get<{ meta: EnquiryMeta }>(`/properties/${property.id}/enquiries?limit=1`)
      .then((res) => setEnquiries(res.meta))
      .catch(() => setEnquiries(null));
  }, [property, seesEnquiries]);

  if (error) return <Panel><ErrorState message={error} onRetry={retry} /></Panel>;
  if (loading || !data || cleansOnly) return <Panel flush><SkeletonRows rows={6} /></Panel>;

  const { today, next7, attention, revenue } = data;
  const tonight = next7[0];
  const manages = can('bookings:manage');
  const done = (message: string) => {
    setDialog(null);
    show(message);
    void reload();
  };

  const newEnquiries = enquiries?.counts.new ?? 0;
  const needs = [
    { count: newEnquiries, text: `${plural(newEnquiries, 'enquiry', 'enquiries')} to answer`, href: '/dashboard/enquiries?status=new' },
    { count: enquiries?.followUpsDue ?? 0, text: `${plural(enquiries?.followUpsDue ?? 0, 'follow-up')} due`, href: '/dashboard/enquiries?followUp=due' },
    { count: attention.pendingDeposits, text: `${plural(attention.pendingDeposits, 'booking')} waiting for a deposit`, href: '/dashboard/bookings?status=pending' },
    { count: attention.unpaidInHouse, text: `${plural(attention.unpaidInHouse, 'guest')} in house with money owing`, href: can('payments:view') ? '/dashboard/payments' : '/dashboard/frontdesk' },
    { count: attention.roomsToClean, text: `${plural(attention.roomsToClean, 'room')} to clean`, href: '/dashboard/housekeeping' },
  ].filter((n) => n.count > 0);

  return (
    <>
      <PageHeader
        title={formatDateLong(today.date)}
        description={`${plural(today.arrivals.length, 'arrival')}, ${plural(today.departures.length, 'departure')}${tonight ? `, ${tonight.occupied} of ${plural(tonight.totalRooms, 'room')} taken tonight` : ''}.`}
      />
      {notice}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Panel flush title="Arriving">
            {today.arrivals.length === 0 ? (
              <EmptyState title="Nobody arrives today" />
            ) : (
              <ul className="divide-y divide-border">
                {today.arrivals.map((s) => (
                  <StayRow
                    key={s.bookingId}
                    stay={s}
                    detail={[
                      s.roomName ?? 'No room yet',
                      plural(s.nights, 'night'),
                      plural(s.guestCount, 'guest'),
                      s.expectedArrivalTime && `expected ${formatTime(s.expectedArrivalTime)}`,
                    ]}
                    warn={s.status !== 'checked_in' && !s.roomReady ? 'Room not cleaned yet' : undefined}
                    action={
                      s.status === 'checked_in' ? (
                        <Status value="checked_in" />
                      ) : manages ? (
                        <Button size="sm" onClick={() => setDialog({ kind: 'in', stay: s })}>Check in</Button>
                      ) : (
                        <Status value={s.status} />
                      )
                    }
                  />
                ))}
              </ul>
            )}
          </Panel>

          <Panel flush title="Leaving">
            {today.departures.length === 0 ? (
              <EmptyState title="Nobody leaves today" />
            ) : (
              <ul className="divide-y divide-border">
                {today.departures.map((s) => (
                  <StayRow
                    key={s.bookingId}
                    stay={s}
                    detail={[s.roomName ?? 'No room', `stayed ${plural(s.nights, 'night')}`]}
                    action={
                      s.status === 'checked_in' && manages ? (
                        <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'out', stay: s })}>Check out</Button>
                      ) : (
                        <Status value={s.status} />
                      )
                    }
                  />
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="order-first space-y-6 xl:order-none">
          <Panel flush title="Needs you">
            {needs.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted md:px-5">Nothing is waiting.</p>
            ) : (
              <ul className="divide-y divide-border">
                {needs.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm font-medium hover:bg-sunken md:px-5">
                      {n.text}
                      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Next 7 nights" className="hidden sm:block">
            <table className="w-full text-sm">
              <caption className="sr-only">Rooms taken per night</caption>
              <tbody>
                {next7.map((d) => (
                  <tr key={d.date}>
                    <th scope="row" className="w-16 py-1.5 text-left font-normal text-muted">
                      {weekday(d.date)} {Number(d.date.slice(8))}
                    </th>
                    <td aria-hidden className="py-1.5">
                      <span className="block h-2 rounded-sm bg-sunken">
                        <span
                          className="block h-2 rounded-sm bg-primary"
                          style={{ width: `${d.totalRooms ? (d.occupied / d.totalRooms) * 100 : 0}%` }}
                        />
                      </span>
                    </td>
                    <td className="tabular w-20 py-1.5 text-right">{d.occupied} of {d.totalRooms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          {revenue && (
            <Panel className="hidden sm:block">
              <p className="text-sm text-muted">Payments received this month</p>
              <p className="mt-1 text-xl font-semibold"><Money amount={revenue.amount} /></p>
              <Link href="/dashboard/financial" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline md:min-h-0">
                Open the money summary
              </Link>
            </Panel>
          )}
        </div>
      </div>

      {dialog?.kind === 'in' && <CheckInDialog stay={toDesk(dialog.stay)} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'out' && <CheckOutDialog stay={toDesk(dialog.stay)} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
}

function StayRow({ stay, detail, warn, action }: { stay: TodayStay; detail: (string | null | false)[]; warn?: string; action: ReactNode }) {
  const owed = stay.depositDue || stay.balanceDue;
  return (
    <li className="flex items-center gap-3 px-4 py-3 md:px-5">
      <div className="min-w-0 flex-1">
        <Link href={`/dashboard/bookings?booking=${stay.bookingId}`} className="font-medium hover:underline">
          {stay.guestName}
        </Link>
        <p className="text-sm text-muted">{detail.filter(Boolean).join(', ')}</p>
        {(!!owed || warn) && (
          <p className={cx('mt-0.5 flex flex-wrap gap-x-3 text-sm text-attention-ink')}>
            {!!owed && (
              <span>{stay.depositDue ? 'Deposit owed' : 'Owes'} <Money amount={owed} /></span>
            )}
            {warn && <span>{warn}</span>}
          </p>
        )}
      </div>
      {stay.guestPhone && (
        <a href={`tel:${stay.guestPhone}`} aria-label={`Call ${stay.guestName}`} className="grid size-11 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink">
          <Phone size={18} aria-hidden />
        </a>
      )}
      {action}
    </li>
  );
}
