'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { Button, Dialog, ErrorState, Money, Notice, SkeletonRows, cx } from '../../components/ui';
import { plural } from '../_catalog/text';
import { errorText, useLoad } from '../_catalog/use-load';
import { AddLineForm, MoveForm, RemoveLineForm, RequestForm } from './stay-forms';
import type { Bill, BillLine, BoardStay } from './types';
import { isMoneyIn } from './types';

interface StayDialogProps {
  stay: BoardStay;
  onClose: () => void;
  onChanged: () => void;
  onMoved: (message: string) => void;
}

type View = { name: 'bill' } | { name: 'line' } | { name: 'move' } | { name: 'request' } | { name: 'remove'; line: BillLine };

export function StayDialog({ stay, onClose, onChanged, onMoved }: StayDialogProps) {
  const { can, role } = useAuth();
  const manages = can('frontdesk:manage');
  const canVoid = role === 'owner' || role === 'manager';
  const bill = useLoad((id) => api.get<Bill>(`/properties/${id}/frontdesk/folio/${stay.id}`));
  const [view, setView] = useState<View>({ name: 'bill' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [posting, setPosting] = useState(false);

  const back = () => setView({ name: 'bill' });
  const saved = (text: string) => {
    setMessage(text);
    setError('');
    back();
    void bill.reload();
    onChanged();
  };

  const addRoomNights = async () => {
    setPosting(true);
    try {
      await api.post(`/properties/${bill.propertyId}/frontdesk/folio/${stay.id}/post-room-charges`);
      saved('Room nights are on the bill.');
    } catch (err) {
      setError(errorText(err, 'The room nights were not added.'));
    }
    setPosting(false);
  };

  const removable = (line: BillLine) =>
    manages && !line.voided_at && line.category !== 'room_charge' && (isMoneyIn(line.category) ? canVoid : true);

  const listed = (bill.data?.items ?? [])
    .filter((l) => !l.voided_at)
    .reduce((sum, l) => sum + (l.is_credit ? -1 : 1) * Math.abs(Number(l.total)), 0);
  // The balance also counts the booking total and payments that have no bill line of their own.
  const unlisted = Math.round(((bill.data?.summary.balance ?? 0) - listed) * 100) / 100;

  return (
    <Dialog open wide onClose={onClose} title={stay.guestName}>
      <div className="mb-5 text-sm">
        <p>{[stay.room ?? 'No room yet', stay.roomType, plural(stay.guestCount, 'guest')].filter(Boolean).join(', ')}</p>
        <p className="text-muted">
          {formatDate(stay.checkIn)} to {formatDate(stay.checkOut)}, {plural(stay.nights, 'night')}
        </p>
        {stay.specialRequests && <p className="mt-2">Request: {stay.specialRequests}</p>}
        <p className="mt-2 flex flex-wrap gap-x-4">
          {stay.guestPhone && (
            <a href={`tel:${stay.guestPhone}`} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
              Call {stay.guestPhone}
            </a>
          )}
          <Link href={`/dashboard/bookings?booking=${stay.id}`} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
            Open booking {stay.referenceNumber}
          </Link>
        </p>
      </div>

      {message && view.name === 'bill' && <Notice tone="positive" className="mb-4">{message}</Notice>}
      {error && view.name === 'bill' && <Notice tone="critical" className="mb-4">{error}</Notice>}

      {view.name === 'line' && <AddLineForm stay={stay} onBack={back} onSaved={saved} />}
      {view.name === 'request' && <RequestForm stay={stay} onBack={back} onSaved={saved} />}
      {view.name === 'move' && <MoveForm stay={stay} onBack={back} onSaved={onMoved} />}
      {view.name === 'remove' && <RemoveLineForm line={view.line} onBack={back} onSaved={saved} />}

      {view.name === 'bill' && (
        <>
          <h3 className="text-base font-semibold">Bill</h3>
          {bill.error ? (
            <ErrorState message={bill.error} onRetry={bill.retry} />
          ) : !bill.data ? (
            <SkeletonRows rows={3} />
          ) : (
            <>
              {bill.data.items.length === 0 ? (
                <p className="py-3 text-sm text-muted">No extra charges yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {bill.data.items.map((line) => (
                    <li key={line.id} className="flex items-center gap-3 py-2 text-sm">
                      <span className={cx('min-w-0 flex-1', line.voided_at && 'text-muted line-through')}>
                        {line.description}
                        {line.quantity > 1 && ` × ${line.quantity}`}
                      </span>
                      <span className={cx(line.voided_at ? 'text-muted line-through' : line.is_credit && 'text-positive')}>
                        {line.is_credit && '−'}
                        <Money amount={Math.abs(Number(line.total))} currency={stay.currency} />
                      </span>
                      {removable(line) && (
                        <Button variant="quiet" size="sm" onClick={() => setView({ name: 'remove', line })} aria-label={`Remove ${line.description}`}>
                          Remove
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {unlisted !== 0 && (
                <p className="flex justify-between gap-3 border-t border-border py-3 text-sm">
                  <span>Booking total, less payments made</span>
                  <Money amount={unlisted} currency={stay.currency} />
                </p>
              )}
              <p className="flex justify-between border-t border-border py-3 font-semibold">
                <span>{bill.data.summary.balance < 0 ? 'Guest is in credit' : 'Still owed'}</span>
                <Money amount={Math.abs(bill.data.summary.balance)} currency={stay.currency} />
              </p>
            </>
          )}
          {manages && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Button onClick={() => setView({ name: 'line' })}>Add charge or payment</Button>
              <Button variant="secondary" loading={posting} onClick={addRoomNights}>Add room nights</Button>
              <Button variant="secondary" onClick={() => setView({ name: 'move' })}>Move to another room</Button>
              {can('housekeeping:manage') && (
                <Button variant="secondary" onClick={() => setView({ name: 'request' })}>Ask housekeeping</Button>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
