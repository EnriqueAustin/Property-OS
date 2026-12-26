'use client';

import { useState } from 'react';
import { Mail } from 'lucide-react';
import { Button, LinkButton, Notice, Panel } from '../ui';
import { Rows } from './rows';
import { CopyButton } from './copy-button';
import { HoldNotice } from './hold-notice';
import { PayActions } from './pay-actions';
import { SaveStay } from './save-stay';
import { errorMessage, requestAccessLink } from './guest-api';
import { formatCurrency, formatDate } from '../../lib/format';

export interface BookingHeldProps {
  propertyName: string;
  location?: string | null;
  reference: string;
  status: string;
  holdExpiresAt: string | null;
  depositAmount: number;
  total: number;
  currency: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  roomName: string;
  planName?: string | null;
  guestName: string;
  email: string;
  includedLevy?: number;
  /** A payment session, when the booking route handed one back. */
  token: string | null;
  /** The property emailed the guest a link to pay instead. */
  accessLinkEmailed?: boolean;
  bookingId: string;
}

/** What a guest sees right after booking. Only a confirmed booking is called confirmed. */
export function BookingHeld(props: BookingHeldProps) {
  const { propertyName, reference, status, depositAmount, total, currency, email, token } = props;
  const [holdExpiresAt, setHoldExpiresAt] = useState(props.holdExpiresAt);
  const [linkState, setLinkState] = useState<'idle' | 'sending' | 'sent'>(props.accessLinkEmailed ? 'sent' : 'idle');
  const [linkError, setLinkError] = useState('');
  const pending = status === 'pending';
  const owing = depositAmount > 0 ? depositAmount : total;

  const sendLink = async () => {
    setLinkState('sending');
    setLinkError('');
    try {
      await requestAccessLink(reference, email);
      setLinkState('sent');
    } catch (err) {
      setLinkError(errorMessage(err));
      setLinkState('idle');
    }
  };

  const rows = [
    { label: 'Room', value: props.planName ? `${props.roomName}, ${props.planName}` : props.roomName },
    { label: 'Check-in', value: formatDate(props.checkIn) },
    { label: 'Check-out', value: formatDate(props.checkOut) },
    { label: 'Guest', value: props.guestName },
    { label: 'Total for the stay', value: <span className="tabular">{formatCurrency(total, currency)}</span>, strong: true },
    ...(depositAmount > 0
      ? [
          { label: pending ? 'Deposit due' : 'Deposit', value: <span className="tabular">{formatCurrency(depositAmount, currency)}</span>, strong: pending },
          { label: 'Balance, paid at check-in', value: <span className="tabular">{formatCurrency(Math.max(total - depositAmount, 0), currency)}</span> },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">{pending ? 'Your room is held' : 'Your booking is confirmed'}</h2>
        <p className="mt-1 text-sm text-muted">
          {pending ? `${props.roomName} at ${propertyName}, ${formatDate(props.checkIn)} to ${formatDate(props.checkOut)}.` : `We look forward to seeing you at ${propertyName}.`}
        </p>
      </div>

      <HoldNotice status={status} holdExpiresAt={holdExpiresAt} depositAmount={depositAmount} currency={currency} />

      <Panel>
        <p className="text-sm text-muted">Booking reference</p>
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="text-xl font-semibold tabular">{reference}</span>
          <CopyButton text={reference} label="booking reference" />
        </p>
        {pending && <p className="mt-1 text-sm text-muted">Use this exact reference if you pay by EFT.</p>}
      </Panel>

      {pending && (
        <Panel title={`Pay ${formatCurrency(owing, currency)} to confirm`}>
          {token ? (
            <PayActions token={token} amount={owing} paymentType={depositAmount > 0 ? 'deposit' : 'balance'} currency={currency} onHoldChange={setHoldExpiresAt} />
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted">
                {props.accessLinkEmailed
                  ? `We have emailed a secure link to ${email}. Open it, then choose to pay the deposit. The bank details for an EFT are on that page.`
                  : 'For your security we email you a one-time link. Open it to pay by card or to see the bank details for an EFT.'}
              </p>
              {linkState === 'sent' ? (
                <Notice tone="positive">
                  If {email} matches this booking, a secure link is on its way. It works once and expires in 30 minutes.
                </Notice>
              ) : (
                <Button className="w-full" onClick={sendLink} loading={linkState === 'sending'} icon={<Mail size={18} aria-hidden />}>
                  Email me the payment link
                </Button>
              )}
              {linkError && <Notice tone="critical">{linkError}</Notice>}
            </div>
          )}
        </Panel>
      )}

      <Panel title="Your stay">
        <Rows rows={rows} />
        {(props.includedLevy ?? 0) > 0 && (
          <p className="mt-2 text-sm text-muted">The total includes a tourism levy of {formatCurrency(props.includedLevy ?? 0, currency)}.</p>
        )}
      </Panel>

      {!pending && (
        <p className="text-sm text-muted">A confirmation email goes to {email}. Keep your reference in case you need to contact {propertyName}.</p>
      )}

      <SaveStay
        propertyName={propertyName}
        location={props.location}
        reference={reference}
        checkIn={props.checkIn}
        checkOut={props.checkOut}
        details={`Booking ref: ${reference}\nRoom: ${props.roomName}\nStatus: ${pending ? 'room held, deposit due' : 'confirmed'}`}
        uid={props.bookingId || reference}
      />

      <div className="print:hidden">
        <LinkButton href={`/guest?ref=${encodeURIComponent(reference)}`} variant="secondary" className="w-full">
          Manage my booking
        </LinkButton>
        <p className="mt-2 text-sm text-muted">View, change or cancel it with your reference and email.</p>
      </div>
    </div>
  );
}
