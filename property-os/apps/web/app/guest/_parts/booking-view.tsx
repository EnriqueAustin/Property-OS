'use client';

import { useState } from 'react';
import { Button, LinkButton, Notice, Panel, Status } from '../../components/ui';
import { HoldNotice } from '../../components/guest/hold-notice';
import { Rows } from '../../components/guest/rows';
import { formatCurrency, formatDate, formatDateTime, formatTime } from '../../lib/format';
import { CancelDialog } from './cancel-dialog';
import { CheckInDialog } from './check-in-dialog';
import { DataRights } from './data-rights';
import { ModifyDialog } from './modify-dialog';
import { ReviewDialog } from './review-dialog';
import type { PortalBooking } from './types';

interface BookingViewProps {
  booking: PortalBooking;
  token: string;
  onChange: (booking: PortalBooking) => void;
  onSignOut: () => void;
}

type DialogName = 'cancel' | 'modify' | 'check-in' | 'review' | null;

const DONE_MESSAGES = {
  cancelled: 'Your booking has been cancelled. A confirmation email is on its way.',
  modified: 'Your booking has been changed. The updated details are below.',
  checkedIn: 'Online check-in is complete. The property has your details.',
  reviewed: 'Thank you for your review. It is published after it has been checked.',
} as const;

export function BookingView({ booking, token, onChange, onSignOut }: BookingViewProps) {
  const [dialog, setDialog] = useState<DialogName>(null);
  const [done, setDone] = useState<keyof typeof DONE_MESSAGES | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const close = () => setDialog(null);
  const shared = { booking, token, onChange };

  const { property, onlineCheckIn: checkIn } = booking;
  const currency = booking.currency;
  const pending = booking.status === 'pending';
  const deposit = Number(booking.depositAmount) || 0;
  const paid = booking.paymentSummary?.totalPaid ?? 0;
  const balance = booking.paymentSummary?.balance ?? Number(booking.totalPrice);
  const payable = !['cancelled', 'no_show', 'checked_out'].includes(booking.status) && !booking.paymentSummary?.fullyPaid;
  const canChange = booking.canModify ?? booking.canCancel;
  const checkedOut = booking.status === 'checked_out';

  const money = (n: number) => <span className="tabular">{formatCurrency(n, currency)}</span>;
  const payRows = [
    { label: 'Nightly rate', value: <span className="tabular">{formatCurrency(Number(booking.nightlyRate), currency)} a night</span> },
    ...(paid > 0 ? [{ label: 'Paid so far', value: money(paid), tone: 'positive' as const }] : []),
    { label: 'Total for the stay', value: money(Number(booking.totalPrice)), strong: true },
    ...(pending && deposit > 0 ? [{ label: 'Deposit due', value: money(deposit), strong: true }] : []),
    ...(booking.paymentSummary ? [{ label: 'Balance', value: money(balance) }] : []),
  ];

  return (
    <div className="space-y-4">
      {done && <Notice tone="positive">{DONE_MESSAGES[done]}</Notice>}

      <Panel>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">Booking reference</p>
            <p className="text-xl font-semibold tabular">{booking.referenceNumber}</p>
          </div>
          <Status value={booking.status} />
        </div>
        <Rows
          className="mt-3"
          rows={[
            { label: 'Check-in', value: `${formatDate(booking.checkIn)}${property.checkInTime ? `, from ${formatTime(property.checkInTime)}` : ''}` },
            { label: 'Check-out', value: `${formatDate(booking.checkOut)}${property.checkOutTime ? `, by ${formatTime(property.checkOutTime)}` : ''}` },
            { label: 'Room', value: booking.room.name },
            { label: 'Stay', value: `${booking.nights} night${booking.nights === 1 ? '' : 's'}, ${booking.guestCount} guest${booking.guestCount === 1 ? '' : 's'}` },
          ]}
        />
      </Panel>

      <HoldNotice status={booking.status} holdExpiresAt={booking.holdExpiresAt} depositAmount={deposit} currency={currency} />
      {pending && payable && (
        <LinkButton href={`/pay/${encodeURIComponent(booking.referenceNumber)}`} className="w-full">
          Pay {formatCurrency(deposit > 0 ? deposit : balance, currency)} to confirm
        </LinkButton>
      )}

      {booking.canCheckInOnline && (
        <Panel title="Check in online" description="Tell the property when you arrive and how, so they are ready for you.">
          <Button onClick={() => setDialog('check-in')}>Check in online</Button>
        </Panel>
      )}

      {checkIn?.completed && !['cancelled', 'no_show'].includes(booking.status) && (
        <Panel title="Online check-in is complete">
          <Rows
            rows={[
              ...(checkIn.expectedArrivalTime ? [{ label: 'Expected arrival', value: formatTime(checkIn.expectedArrivalTime) }] : []),
              ...(checkIn.vehicleRegistration ? [{ label: 'Vehicle', value: checkIn.vehicleRegistration }] : []),
              ...(checkIn.dietaryRequirements ? [{ label: 'Dietary requirements', value: checkIn.dietaryRequirements }] : []),
              ...(checkIn.completedAt ? [{ label: 'Completed', value: formatDateTime(checkIn.completedAt) }] : []),
            ]}
          />
        </Panel>
      )}

      <Panel title="Payment">
        <Rows rows={payRows} />
      </Panel>

      <Panel title={property.name}>
        <p className="text-sm text-muted">
          {[property.address, property.city].filter(Boolean).join(', ')}
          {property.phone && (
            <>
              <br />
              <a href={`tel:${property.phone.replace(/\s/g, '')}`} className="font-medium text-primary underline">
                {property.phone}
              </a>
            </>
          )}
        </p>
      </Panel>

      {booking.specialRequests && (
        <Panel title="Your special requests">
          <p className="text-sm text-muted">{booking.specialRequests}</p>
        </Panel>
      )}

      {checkedOut && !reviewed && (
        <Panel title="How was your stay?" description={`Your feedback helps ${property.name} and future guests.`}>
          <Button onClick={() => setDialog('review')}>Write a review</Button>
        </Panel>
      )}
      {reviewed && <Notice tone="positive">{DONE_MESSAGES.reviewed}</Notice>}

      {checkedOut && property.slug && (
        <LinkButton href={`/book/${property.slug}`} variant="secondary" className="w-full">
          Book {property.name} again
        </LinkButton>
      )}

      <DataRights {...shared} />

      <div className="flex flex-col gap-2">
        {booking.canCancel && canChange && (
          <Button variant="secondary" onClick={() => setDialog('modify')}>
            Change dates or guests
          </Button>
        )}
        {booking.canCancel && (
          <Button variant="secondary" className="text-critical" onClick={() => setDialog('cancel')}>
            Cancel this booking
          </Button>
        )}
        <Button variant="quiet" onClick={onSignOut}>
          Look up another booking
        </Button>
      </div>

      {dialog === 'cancel' && <CancelDialog open onClose={close} onCancelled={() => setDone('cancelled')} {...shared} />}
      {dialog === 'modify' && <ModifyDialog open onClose={close} onSaved={() => setDone('modified')} {...shared} />}
      {dialog === 'check-in' && <CheckInDialog open onClose={close} onDone={() => setDone('checkedIn')} {...shared} />}
      {dialog === 'review' && <ReviewDialog open onClose={close} onDone={() => setReviewed(true)} booking={booking} />}
    </div>
  );
}
