'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Copy, Mail, Phone } from 'lucide-react';
import { Button, ErrorState, LinkButton, Money, Notice, PageHeader, Panel, Skeleton, Status } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatDate, formatDateTime } from '../../lib/format';
import { CheckInDialog, CheckOutDialog } from '../_desk/stay-dialogs';
import { errorText } from '../_catalog/use-load';
import { CancelDialog, EditDialog, PaymentDialog } from './booking-dialogs';
import { guestName, holdExpiry, sourceLabel } from './types';
import type { BookingDetail as Detail, PaymentSummary } from './types';

type Dialogs = 'checkin' | 'checkout' | 'cancel' | 'payment' | 'edit' | null;

export function BookingDetail({ bookingId, onBack, onListChanged }: { bookingId: string; onBack: () => void; onListChanged: () => void }) {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const canManage = can('bookings:manage');
  const canMoney = can('payments:manage');
  const [booking, setBooking] = useState<Detail | null>(null);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const [invoice, setInvoice] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; emailed: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setError('');
    try {
      setBooking(await api.get<Detail>(`/properties/${propertyId}/bookings/${bookingId}`));
    } catch (err) {
      setError(errorText(err, "This booking didn't load."));
      return;
    }
    if (can('payments:view')) {
      try {
        setSummary(await api.get<PaymentSummary>(`/properties/${propertyId}/bookings/${bookingId}/payment-summary`));
      } catch {
        setSummary(null);
      }
    }
  }, [propertyId, bookingId, can]);

  useEffect(() => { void load(); }, [load]);

  const done = (text: string) => {
    setDialog(null);
    setMessage(text);
    setProblem('');
    setInvoice(null);
    setLink(null);
    onListChanged();
    void load();
  };

  const run = async (key: string, fn: () => Promise<void>, failure: string) => {
    setBusy(key);
    setProblem('');
    setMessage('');
    try {
      await fn();
    } catch (err) {
      setProblem(errorText(err, failure));
    } finally {
      setBusy('');
    }
  };

  const confirm = () =>
    run('confirm', async () => {
      await api.patch(`/properties/${propertyId}/bookings/${bookingId}/status`, { status: 'confirmed' });
      done('Booking confirmed.');
    }, "The booking wasn't confirmed.");

  const noShow = () =>
    run('noshow', async () => {
      await api.patch(`/properties/${propertyId}/bookings/${bookingId}/status`, { status: 'no_show' });
      done('Marked as a no-show.');
    }, "The booking wasn't updated.");

  const makeInvoice = () =>
    run('invoice', async () => {
      const res = await api.post<{ invoiceNumber: string }>(`/properties/${propertyId}/bookings/${bookingId}/invoice`, {});
      setInvoice(res.invoiceNumber);
    }, "The invoice wasn't made.");

  const emailInvoice = () =>
    run('invoice-mail', async () => {
      await api.post(`/properties/${propertyId}/bookings/${bookingId}/invoice/send`, {});
      setMessage(`Invoice emailed to ${booking?.guest?.email ?? 'the guest'}.`);
    }, "The invoice wasn't emailed.");

  const paymentLink = () =>
    run('link', async () => {
      const res = await api.post<{ paymentUrl: string; emailed?: boolean }>(`/properties/${propertyId}/bookings/${bookingId}/payment-link`, {});
      setLink({ url: res.paymentUrl, emailed: !!res.emailed });
    }, "The payment link wasn't made.");

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setMessage('Payment link copied.');
    } catch {
      setProblem("Your browser wouldn't copy it. Select the link and copy it by hand.");
    }
  };

  if (error) return <div className="mx-auto max-w-3xl"><BackButton onBack={onBack} /><ErrorState message={error} onRetry={load} /></div>;
  if (!booking) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const status = booking.status;
  const open = !['cancelled', 'no_show'].includes(status);
  const owed = summary ? summary.balance : null;
  const hold = holdExpiry(booking);
  const deposit = Number(booking.deposit_amount) || 0;
  const stay = { id: booking.id, guestName: guestName(booking), room: booking.room?.name ?? null, balance: owed };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackButton onBack={onBack} />
      <PageHeader
        title={guestName(booking)}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Status value={status} />
            <span>Reference {booking.reference_number}, from {sourceLabel(booking.source).toLowerCase()}</span>
          </span>
        }
        actions={canManage && status !== 'cancelled' && <Button variant="secondary" onClick={() => setDialog('edit')}>Edit</Button>}
      />

      {message && <Notice tone="positive">{message}</Notice>}
      {problem && <Notice tone="critical">{problem}</Notice>}

      {canManage && <NextStep status={status} deposit={deposit} hold={hold} canMoney={canMoney} busy={busy} onConfirm={confirm} onPay={() => setDialog('payment')} onCheckIn={() => setDialog('checkin')} onCheckOut={() => setDialog('checkout')} />}

      <Panel title="Stay">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Item label="Arrives">{formatDate(booking.check_in.slice(0, 10))}</Item>
          <Item label="Leaves">{formatDate(booking.check_out.slice(0, 10))}</Item>
          <Item label="Nights">{booking.nights}</Item>
          <Item label="Guests">{booking.guest_count ?? 'Not recorded'}</Item>
          <Item label="Room">{booking.room ? `${booking.room.name}${booking.room.room_type ? `, ${booking.room.room_type.name}` : ''}` : 'No room assigned'}</Item>
          <Item label="Nightly rate"><Money amount={booking.nightly_rate} currency={booking.currency} /></Item>
        </dl>
      </Panel>

      <Panel title="Money">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <Item label="Total"><Money amount={booking.total_price} currency={booking.currency} className="font-semibold" /></Item>
          {summary && <Item label="Paid so far"><Money amount={summary.totalPaid} currency={booking.currency} /></Item>}
          {summary && <Item label={summary.balance > 0 ? 'Still owed' : 'Owed'}><Money amount={summary.balance} currency={booking.currency} className={summary.balance > 0 ? 'font-semibold' : undefined} /></Item>}
          {status === 'pending' && deposit > 0 && <Item label="Deposit due"><Money amount={deposit} currency={booking.currency} /></Item>}
          {hold && <Item label="Room held until">{formatDateTime(hold)}</Item>}
        </dl>
        {!summary && <p className="mt-3 text-sm text-muted">What has been paid is shown to people who can see payments.</p>}
      </Panel>

      <Panel title="Guest">
        <div className="space-y-1 text-sm">
          <p className="font-medium">{guestName(booking)}</p>
          {booking.guest?.phone && <a className="inline-flex min-h-11 items-center gap-2 text-primary underline" href={`tel:${booking.guest.phone}`}><Phone size={16} aria-hidden />{booking.guest.phone}</a>}
          <br />
          {booking.guest?.email && <a className="inline-flex min-h-11 items-center gap-2 break-all text-primary underline" href={`mailto:${booking.guest.email}`}><Mail size={16} aria-hidden />{booking.guest.email}</a>}
          {!booking.guest?.phone && !booking.guest?.email && <p className="text-muted">No contact details saved.</p>}
        </div>
        {(booking.special_requests || booking.internal_notes) && (
          <dl className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
            {booking.special_requests && <Item label="Guest requests"><span className="whitespace-pre-wrap">{booking.special_requests}</span></Item>}
            {booking.internal_notes && <Item label="Notes for staff"><span className="whitespace-pre-wrap">{booking.internal_notes}</span></Item>}
          </dl>
        )}
        {booking.cancellation_reason && <p className="mt-4 text-sm text-muted">Cancelled: {booking.cancellation_reason}</p>}
      </Panel>

      {(canManage || canMoney) && open && (
        <Panel title="Other actions">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {canMoney && <Button variant="secondary" onClick={() => setDialog('payment')}>Record payment</Button>}
            {canMoney && <Button variant="secondary" loading={busy === 'link'} onClick={paymentLink}>Make payment link</Button>}
            {canMoney && <Button variant="secondary" loading={busy === 'invoice'} onClick={makeInvoice}>Make invoice</Button>}
            {canManage && status === 'confirmed' && <Button variant="secondary" loading={busy === 'noshow'} onClick={noShow}>Mark as no-show</Button>}
            {canManage && ['pending', 'confirmed'].includes(status) && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel booking</Button>}
          </div>
          {link && (
            <div className="mt-4 space-y-2 rounded-md bg-sunken p-3 text-sm">
              <p>{link.emailed ? `Payment link emailed to ${booking.guest?.email}.` : 'Payment link made. It was not emailed.'}</p>
              <p className="break-all">{link.url}</p>
              <Button size="sm" variant="secondary" icon={<Copy size={16} aria-hidden />} onClick={copyLink}>Copy link</Button>
            </div>
          )}
          {invoice && (
            <div className="mt-4 space-y-2 rounded-md bg-sunken p-3 text-sm">
              <p>Invoice {invoice} is ready.</p>
              <div className="flex flex-wrap gap-2">
                <LinkButton size="sm" variant="secondary" href={`/dashboard/invoices/${encodeURIComponent(invoice)}`}>Open or print</LinkButton>
                {booking.guest?.email && <Button size="sm" variant="secondary" loading={busy === 'invoice-mail'} onClick={emailInvoice}>Email to guest</Button>}
              </div>
            </div>
          )}
        </Panel>
      )}

      {dialog === 'checkin' && <CheckInDialog stay={stay} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'checkout' && <CheckOutDialog stay={stay} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'cancel' && <CancelDialog booking={booking} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'payment' && <PaymentDialog booking={booking} owed={owed} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'edit' && <EditDialog booking={booking} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}

function NextStep({ status, deposit, hold, canMoney, busy, onConfirm, onPay, onCheckIn, onCheckOut }: {
  status: string; deposit: number; hold: string | null; canMoney: boolean; busy: string;
  onConfirm: () => void; onPay: () => void; onCheckIn: () => void; onCheckOut: () => void;
}) {
  if (status === 'pending') {
    return (
      <Notice
        tone="attention"
        action={
          <span className="flex flex-wrap gap-2">
            {canMoney && deposit > 0 && <Button size="sm" onClick={onPay}>Record deposit</Button>}
            <Button size="sm" variant="secondary" loading={busy === 'confirm'} onClick={onConfirm}>Confirm without deposit</Button>
          </span>
        }
      >
        Waiting for {deposit > 0 ? <>the deposit of <Money amount={deposit} /></> : 'the guest'}. This booking is not confirmed.
        {hold && <> The room is held until {formatDateTime(hold)}.</>}
      </Notice>
    );
  }
  if (status === 'confirmed') return <Notice tone="info" action={<Button size="sm" onClick={onCheckIn}>Check in</Button>}>Confirmed. Check the guest in when they arrive.</Notice>;
  if (status === 'checked_in') return <Notice tone="info" action={<Button size="sm" onClick={onCheckOut}>Check out</Button>}>The guest is in the house.</Notice>;
  return null;
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Link
      href="/dashboard/bookings"
      onClick={(e) => {
        e.preventDefault();
        onBack();
      }}
      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline"
    >
      <ArrowLeft size={16} aria-hidden /> All bookings
    </Link>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
