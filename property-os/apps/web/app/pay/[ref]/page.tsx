'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Mail } from 'lucide-react';
import { Button, Field, Input, LinkButton, Notice, Panel, Skeleton } from '../../components/ui';
import { GuestShell } from '../../components/guest/guest-shell';
import { HoldNotice } from '../../components/guest/hold-notice';
import { PayActions } from '../../components/guest/pay-actions';
import { Rows } from '../../components/guest/rows';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { clearGuestToken, errorMessage, guestRequest, readGuestToken, redeemAccessToken, requestAccessLink } from '../../components/guest/guest-api';
import { formatCurrency, formatDate } from '../../lib/format';

interface PayBooking {
  referenceNumber: string;
  status: string;
  holdExpiresAt: string | null;
  depositAmount: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  totalPrice: number;
  currency: string;
  guest: { firstName: string; lastName: string; email: string } | null;
  room: { name: string } | null;
  property: { name: string } | null;
  paymentSummary: { totalPaid: number; balance: number; fullyPaid: boolean } | null;
}

type Phase = 'checking' | 'sign-in' | 'ready';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PaymentPage() {
  const { ref } = useParams<{ ref: string }>();
  const [phase, setPhase] = useState<Phase>('checking');
  const [token, setToken] = useState<string | null>(null);
  const [booking, setBooking] = useState<PayBooking | null>(null);
  const [holdOverride, setHoldOverride] = useState<string | null | undefined>(undefined);
  const [returnStatus, setReturnStatus] = useState<'success' | 'cancelled' | null>(null);
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const loadBooking = useCallback(async (sessionToken: string) => {
    const data = await guestRequest<PayBooking>('/public/bookings/details', { token: sessionToken });
    if (data.referenceNumber.toUpperCase() !== decodeURIComponent(ref).toUpperCase()) {
      setNotice('');
      setPhase('sign-in');
      return;
    }
    setBooking(data);
    if (data.guest?.email) setEmail(data.guest.email);
    setToken(sessionToken);
    setPhase('ready');
  }, [ref]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const status = url.searchParams.get('status');
    if (status === 'success' || status === 'cancelled') setReturnStatus(status);

    const urlToken = url.searchParams.get('token');
    const start = async () => {
      try {
        if (urlToken) {
          url.searchParams.delete('token');
          window.history.replaceState({}, '', url.pathname + url.search);
          await loadBooking(await redeemAccessToken(urlToken));
          return;
        }
        const stored = readGuestToken();
        if (stored) {
          await loadBooking(stored);
          return;
        }
      } catch (err) {
        clearGuestToken();
        setNotice(urlToken ? errorMessage(err, 'This link is invalid or has expired.') : 'Your secure session has ended. Request a new link below.');
      }
      setPhase('sign-in');
    };
    void start();
  }, [loadBooking]);

  const sendLink = async () => {
    if (!EMAIL.test(email.trim())) {
      setEmailError(email.trim() ? 'This email address does not look right.' : 'Enter the email address you booked with.');
      focusFirstInvalid();
      return;
    }
    setEmailError('');
    setSending(true);
    try {
      await requestAccessLink(ref, email.trim());
      setSent(true);
    } catch (err) {
      setNotice(errorMessage(err, 'We could not send the link. Please try again shortly.'));
    }
    setSending(false);
  };

  if (phase === 'checking') {
    return (
      <GuestShell fallbackTitle="Pay for your booking">
        <div className="space-y-3" role="status" aria-label="Checking your link">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </GuestShell>
    );
  }

  if (phase === 'sign-in' || !booking || !token) {
    return (
      <GuestShell fallbackTitle="Pay for your booking">
        <Panel title="Pay for your booking" description={`Booking reference ${ref}`}>
          <div className="space-y-4">
            {notice && <Notice tone="critical">{notice}</Notice>}
            {sent ? (
              <Notice tone="positive">
                If a booking matches those details, a secure payment link has been emailed to the address on file. It expires in 30 minutes and can only be used
                once. Open it to continue to payment.
              </Notice>
            ) : (
              <>
                <p className="text-sm text-muted">
                  For your security, we email a one-time link to the address on your booking. Open it to see what you owe and to pay.
                </p>
                <Field label="Email address on the booking" error={emailError}>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="you@example.com" />
                </Field>
                <Button className="w-full" onClick={sendLink} loading={sending} icon={<Mail size={18} aria-hidden />}>
                  Email me a secure payment link
                </Button>
              </>
            )}
          </div>
        </Panel>
      </GuestShell>
    );
  }

  const summary = booking.paymentSummary;
  const paid = summary?.totalPaid ?? 0;
  const balance = summary?.balance ?? Number(booking.totalPrice);
  const deposit = Number(booking.depositAmount) || 0;
  const depositDue = booking.status === 'pending' && deposit > 0 && paid === 0;
  const due = depositDue ? deposit : balance;
  const inactive = booking.status === 'cancelled' || booking.status === 'no_show';
  const holdExpiresAt = holdOverride === undefined ? booking.holdExpiresAt : holdOverride;
  const currency = booking.currency || 'ZAR';

  const rows = [
    { label: 'Booking reference', value: <span className="font-semibold tabular">{booking.referenceNumber}</span> },
    ...(booking.guest ? [{ label: 'Guest', value: `${booking.guest.firstName} ${booking.guest.lastName}`.trim() }] : []),
    ...(booking.room?.name ? [{ label: 'Room', value: booking.room.name }] : []),
    { label: 'Stay', value: `${formatDate(booking.checkIn)} to ${formatDate(booking.checkOut)}` },
    { label: 'Total for the stay', value: <span className="tabular">{formatCurrency(Number(booking.totalPrice), currency)}</span> },
    ...(paid > 0 ? [{ label: 'Paid so far', value: <span className="tabular">{formatCurrency(paid, currency)}</span>, tone: 'positive' as const }] : []),
    { label: depositDue ? 'Deposit due' : 'Balance due', value: <span className="tabular">{formatCurrency(due, currency)}</span>, strong: true },
  ];

  return (
    <GuestShell property={booking.property?.name ? { name: booking.property.name } : null} fallbackTitle="Pay for your booking">
      <div className="space-y-4">
        {returnStatus === 'success' && (
          <Notice tone="positive">Thank you, your payment was submitted. It can take a few minutes to be received. We email you once it has been.</Notice>
        )}
        {returnStatus === 'cancelled' && <Notice tone="attention">The payment was cancelled and you have not been charged. You can try again below.</Notice>}

        <HoldNotice status={booking.status} holdExpiresAt={holdExpiresAt} depositAmount={depositDue ? deposit : 0} currency={currency} />

        <Panel title="Your booking">
          <Rows rows={rows} />
        </Panel>

        {inactive ? (
          <Notice tone="critical">This booking can no longer be paid. Please contact the property.</Notice>
        ) : summary?.fullyPaid ? (
          <Notice tone="positive">This booking is paid in full. There is nothing more to pay.</Notice>
        ) : (
          <Panel title={`Pay ${formatCurrency(due, currency)}`}>
            <PayActions token={token} amount={due} paymentType={depositDue ? 'deposit' : 'balance'} currency={currency} onHoldChange={setHoldOverride} />
          </Panel>
        )}

        <LinkButton href={`/guest?ref=${encodeURIComponent(booking.referenceNumber)}`} variant="quiet" className="w-full">
          Manage my booking
        </LinkButton>
      </div>
    </GuestShell>
  );
}
