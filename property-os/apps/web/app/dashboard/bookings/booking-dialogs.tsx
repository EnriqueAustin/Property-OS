'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatDate } from '../../lib/format';
import { errorText } from '../_catalog/use-load';
import { guestName } from './types';
import type { BookingDetail } from './types';

interface DialogProps {
  booking: BookingDetail;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function CancelDialog({ booking, onClose, onDone }: DialogProps) {
  const { property } = useAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/properties/${property!.id}/bookings/${booking.id}/cancel`, { reason: reason.trim() || undefined });
      onDone(`Booking ${booking.reference_number} is cancelled.`);
    } catch (err) {
      setError(errorText(err, "The booking wasn't cancelled."));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Cancel booking ${booking.reference_number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep booking</Button>
          <Button variant="danger" loading={busy} onClick={submit}>Cancel booking</Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          This cancels {guestName(booking)}’s stay from {formatDate(booking.check_in)} to {formatDate(booking.check_out)} and frees the room. It can’t be undone.
        </p>
        <Field label="Reason" optional>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}

export function PaymentDialog({ booking, owed, onClose, onDone }: DialogProps & { owed: number | null }) {
  const { property } = useAuth();
  const due = owed && owed > 0 ? owed : Number(booking.total_price);
  const deposit = Number(booking.deposit_amount) || 0;
  const suggested = booking.status === 'pending' && deposit > 0 ? Math.min(deposit, due) : due;
  const [amount, setAmount] = useState(String(suggested));
  const [paymentType, setPaymentType] = useState(booking.status === 'pending' ? 'deposit' : 'balance');
  const [provider, setProvider] = useState('cash');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount above zero.');
    setBusy(true);
    setError('');
    try {
      await api.post(`/properties/${property!.id}/payments/manual`, {
        bookingId: booking.id,
        amount: value,
        paymentType,
        provider,
        notes: notes.trim() || undefined,
      });
      onDone('Payment recorded.');
    } catch (err) {
      setError(errorText(err, "The payment wasn't recorded."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title="Record a payment">
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-sm text-muted">For booking {booking.reference_number}, {guestName(booking)}.</p>
        <Field label="Amount received (rand)">
          <Input type="number" inputMode="decimal" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="This pays for">
            <Select value={paymentType} onChange={(e) => setPaymentType(e.target.value)}>
              <option value="deposit">Deposit</option>
              <option value="balance">Balance</option>
              <option value="full">Everything</option>
            </Select>
          </Field>
          <Field label="How they paid">
            <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="cash">Cash</option>
              <option value="card_manual">Card machine</option>
              <option value="eft">EFT</option>
              <option value="payfast">PayFast</option>
            </Select>
          </Field>
        </div>
        <Field label="Note" optional>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example, receipt number" />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Record payment</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function EditDialog({ booking, onClose, onDone }: DialogProps) {
  const { property } = useAuth();
  const closed = ['cancelled', 'checked_out', 'no_show'].includes(booking.status);
  const started = booking.status === 'checked_in';
  const [checkIn, setCheckIn] = useState(booking.check_in.slice(0, 10));
  const [checkOut, setCheckOut] = useState(booking.check_out.slice(0, 10));
  const [guests, setGuests] = useState(String(booking.guest_count ?? 1));
  const [requests, setRequests] = useState(booking.special_requests ?? '');
  const [internal, setInternal] = useState(booking.internal_notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkOut <= checkIn) return setError('The check-out date must be after check-in.');
    const count = Number(guests);
    if (!Number.isInteger(count) || count < 1) return setError('Enter how many guests are staying.');
    setBusy(true);
    setError('');
    try {
      await api.patch(`/properties/${property!.id}/bookings/${booking.id}`, {
        ...(closed ? {} : { checkIn, checkOut, guestCount: count }),
        specialRequests: requests,
        internalNotes: internal,
      });
      onDone('Booking updated.');
    } catch (err) {
      setError(errorText(err, "The booking wasn't updated."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`Edit booking ${booking.reference_number}`} wide>
      <form onSubmit={submit} noValidate className="space-y-4">
        {closed && <Notice tone="info">This booking is closed, so only the notes can change.</Notice>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Check-in" hint={started ? 'Can’t change after check-in.' : undefined}>
            <Input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} disabled={closed || started} />
          </Field>
          <Field label="Check-out">
            <Input type="date" value={checkOut} min={checkIn} onChange={(e) => setCheckOut(e.target.value)} disabled={closed} />
          </Field>
          <Field label="Guests">
            <Input type="number" inputMode="numeric" min={1} value={guests} onChange={(e) => setGuests(e.target.value)} disabled={closed} />
          </Field>
        </div>
        <Field label="Guest requests" hint="Shown to the guest.">
          <Textarea value={requests} onChange={(e) => setRequests(e.target.value)} />
        </Field>
        <Field label="Notes for staff" hint="The guest never sees these.">
          <Textarea value={internal} onChange={(e) => setInternal(e.target.value)} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save changes</Button>
        </div>
      </form>
    </Dialog>
  );
}
