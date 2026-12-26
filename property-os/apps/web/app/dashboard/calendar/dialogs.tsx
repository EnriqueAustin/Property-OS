'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { addDays, nightsBetween } from '../../lib/dates';
import { formatDate } from '../../lib/format';
import { Button, Dialog, Field, Input, Money, Notice, Select, Status, buttonClass, cx } from '../../components/ui';
import { plural } from '../_catalog/text';
import { errorText } from '../_catalog/use-load';
import type { CalendarBooking, CalendarRoom } from './types';
import { SOURCE_LABEL } from './types';

interface NightProps {
  room: CalendarRoom;
  date: string;
  onClose: () => void;
  onDone: (message: string) => void;
}

const EMPTY = { firstName: '', lastName: '', email: '', phone: '', guests: '2', source: 'phone' };

/** A free night was chosen: book it, or close the room. */
export function FreeNightDialog({ room, date, onClose, onDone }: NightProps) {
  const { property, can } = useAuth();
  const canBook = can('bookings:manage');
  const canClose = can('frontdesk:manage') || can('inventory:manage');
  const [mode, setMode] = useState<'book' | 'close'>(canBook ? 'book' : 'close');
  const [checkOut, setCheckOut] = useState(addDays(date, 1));
  const [form, setForm] = useState(EMPTY);
  const [reason, setReason] = useState('maintenance');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nights = checkOut > date ? nightsBetween(date, checkOut) : 0;
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async () => {
    if (!nights) return setError('The last day must be after the first night.');
    if (mode === 'book' && (!form.firstName.trim() || !form.lastName.trim())) return setError("Fill in the guest's first and last name.");
    setBusy(true);
    setError('');
    try {
      if (mode === 'book') {
        await api.post(`/properties/${property!.id}/bookings/create`, {
          propertyId: property!.id,
          roomId: room.id,
          checkIn: date,
          checkOut,
          source: form.source,
          guestCount: Number(form.guests) || 1,
          guest: {
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            email: form.email.trim() || undefined,
            phone: form.phone.trim() || undefined,
          },
        });
        onDone(`${form.firstName.trim()} ${form.lastName.trim()} is booked into ${room.name}.`);
      } else {
        // The API range includes its last date, which is the last closed night.
        await api.post(`/properties/${property!.id}/availability/block`, {
          room_id: room.id,
          start_date: date,
          end_date: addDays(checkOut, -1),
          reason,
        });
        onDone(`${room.name} is closed for ${plural(nights, 'night')}.`);
      }
    } catch (err) {
      setError(errorText(err, 'That was not saved. Try again.'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${room.name}, ${formatDate(date)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={submit}>{mode === 'book' ? 'Create booking' : 'Close room'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {canBook && canClose && (
          <div role="group" aria-label="What to do" className="grid grid-cols-2 gap-1 rounded-md bg-sunken p-1">
            {(['book', 'close'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cx('min-h-11 rounded text-sm font-medium', mode === m ? 'bg-surface text-ink' : 'text-muted')}>
                {m === 'book' ? 'Book a guest' : 'Close the room'}
              </button>
            ))}
          </div>
        )}
        <Field label={mode === 'book' ? 'Check-out' : 'Open again on'} hint={nights ? plural(nights, 'night') : undefined}>
          <Input type="date" min={addDays(date, 1)} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
        </Field>
        {mode === 'book' ? (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Field label="First name"><Input value={form.firstName} onChange={set('firstName')} /></Field>
              <Field label="Last name"><Input value={form.lastName} onChange={set('lastName')} /></Field>
            </div>
            <Field label="Phone" optional><Input type="tel" value={form.phone} onChange={set('phone')} /></Field>
            <Field label="Email" optional><Input type="email" value={form.email} onChange={set('email')} /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Guests"><Input type="number" min={1} value={form.guests} onChange={set('guests')} /></Field>
              <Field label="Came from">
                <Select value={form.source} onChange={set('source')}>
                  <option value="phone">Phone</option>
                  <option value="walk_in">Walk-in</option>
                  <option value="direct">Your website</option>
                  <option value="manual">Other</option>
                </Select>
              </Field>
            </div>
          </>
        ) : (
          <Field label="Reason">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="maintenance">Repairs</option>
              <option value="owner_use">Owner&apos;s use</option>
              <option value="renovation">Renovation</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        )}
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}

export function ClosedNightDialog({ room, date, from, to, onClose, onDone }: NightProps & { from: string; to: string }) {
  const { property, can } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reopen = async () => {
    setBusy(true);
    try {
      await api.post(`/properties/${property!.id}/availability/unblock`, { room_id: room.id, start_date: from, end_date: to });
      onDone(`${room.name} is open again.`);
    } catch (err) {
      setError(errorText(err, 'The room was not reopened. Try again.'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${room.name} is closed`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Leave closed</Button>
          {(can('frontdesk:manage') || can('inventory:manage')) && <Button loading={busy} onClick={reopen}>Reopen these nights</Button>}
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p>
          {from === to ? `The night of ${formatDate(date)}.` : `The nights of ${formatDate(from)} to ${formatDate(to)}, as shown on this page.`}
        </p>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}

export function BookingPeek({ booking, room, onClose }: { booking: CalendarBooking; room: string; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${booking.guest?.first_name ?? 'Guest'} ${booking.guest?.last_name ?? ''}`}
      footer={<Link href={`/dashboard/bookings?booking=${booking.id}`} className={buttonClass()}>Open booking</Link>}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted">Status</dt>
        <dd><Status value={booking.status} /></dd>
        <dt className="text-muted">Room</dt>
        <dd>{room}</dd>
        <dt className="text-muted">Stay</dt>
        <dd>{formatDate(booking.check_in)} to {formatDate(booking.check_out)}, {plural(nightsBetween(booking.check_in, booking.check_out), 'night')}</dd>
        <dt className="text-muted">Came from</dt>
        <dd>{SOURCE_LABEL[booking.source] ?? booking.source}</dd>
        {booking.total_price != null && (
          <>
            <dt className="text-muted">Total</dt>
            <dd><Money amount={booking.total_price} /></dd>
          </>
        )}
        <dt className="text-muted">Reference</dt>
        <dd>{booking.reference_number}</dd>
      </dl>
    </Dialog>
  );
}
