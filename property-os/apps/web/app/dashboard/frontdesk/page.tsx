'use client';

import { useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDateLong, formatTime } from '../../lib/format';
import { Button, EmptyState, ErrorState, Money, PageHeader, Panel, SkeletonRows } from '../../components/ui';
import { useFlash } from '../_catalog/flash';
import { plural } from '../_catalog/text';
import { useLoad } from '../_catalog/use-load';
import { CheckInDialog, CheckOutDialog } from '../_desk/stay-dialogs';
import type { DeskStay } from '../_desk/stay-dialogs';
import { StayDialog } from './stay-dialog';
import type { Board, BoardStay } from './types';

const toDesk = (s: BoardStay): DeskStay => ({
  id: s.id,
  guestName: s.guestName,
  room: s.room,
  balance: s.balance,
  idOnFile: s.onlineCheckInCompleted,
});

export default function FrontdeskPage() {
  const { can } = useAuth();
  const { data: board, error, loading, reload, retry } = useLoad((id) => api.get<Board>(`/properties/${id}/frontdesk/today`));
  const { show, notice } = useFlash();
  const [dialog, setDialog] = useState<{ kind: 'in' | 'out' | 'stay'; stay: BoardStay } | null>(null);

  if (error) return <Panel><ErrorState message={error} onRetry={retry} /></Panel>;
  if (loading || !board) return <Panel flush><SkeletonRows rows={6} /></Panel>;

  const manages = can('bookings:manage');
  const done = (message: string) => {
    setDialog(null);
    show(message);
    void reload();
  };
  const overdue = board.overdueDepartures ?? [];
  const leavingIds = new Set([...board.departures, ...overdue].map((s) => s.id));
  const staying = board.inHouse.filter((s) => !leavingIds.has(s.id));

  const section = (title: string, stays: BoardStay[], action: 'in' | 'out' | null, empty: string) => (
    <Panel flush title={title} actions={<span className="text-sm text-muted">{plural(stays.length, 'booking')}</span>}>
      {stays.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="divide-y divide-border">
          {stays.map((s) => (
            <li key={s.id} className="flex items-center gap-3 pr-4 md:pr-5">
              <button type="button" onClick={() => setDialog({ kind: 'stay', stay: s })} className="min-h-11 min-w-0 flex-1 px-4 py-3 text-left hover:bg-sunken md:px-5">
                <span className="font-medium">{s.guestName}</span>
                <span className="block text-sm text-muted">
                  {[
                    s.room ?? 'No room yet',
                    plural(s.nights, 'night'),
                    plural(s.guestCount, 'guest'),
                    s.expectedArrivalTime && s.status !== 'checked_in' && `expected ${formatTime(s.expectedArrivalTime)}`,
                    s.onlineCheckInCompleted && s.status !== 'checked_in' && 'checked in online',
                  ].filter(Boolean).join(', ')}
                </span>
                {s.specialRequests && <span className="block truncate text-sm text-muted">Request: {s.specialRequests}</span>}
                {(s.balance > 0 || s.isOverdue) && (
                  <span className="flex flex-wrap gap-x-3 text-sm">
                    {s.isOverdue && <span className="text-critical">Should have left {plural(s.overdueDays ?? 1, 'day')} ago</span>}
                    {s.balance > 0 && <span className="text-attention-ink">Owes <Money amount={s.balance} currency={s.currency} /></span>}
                  </span>
                )}
              </button>
              {manages && action && (
                <Button size="sm" variant={action === 'in' ? 'primary' : 'secondary'} onClick={() => setDialog({ kind: action, stay: s })}>
                  {action === 'in' ? 'Check in' : 'Check out'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <>
      <PageHeader title="Front desk" description={`${formatDateLong(board.date)}. Choose a guest to see their bill, move them or send a request.`} />
      {notice}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          {overdue.length > 0 && section('Past their check-out date', overdue, 'out', '')}
          {section('Still to arrive', board.arrivals, 'in', 'Everyone due today has arrived')}
          {section('Leaving today', board.departures, 'out', 'Nobody else leaves today')}
        </div>
        {section('Staying on', staying, null, 'Nobody else is in house')}
      </div>
      {dialog?.kind === 'in' && <CheckInDialog stay={toDesk(dialog.stay)} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'out' && <CheckOutDialog stay={toDesk(dialog.stay)} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'stay' && (
        <StayDialog stay={dialog.stay} onClose={() => setDialog(null)} onChanged={() => void reload()} onMoved={done} />
      )}
    </>
  );
}
