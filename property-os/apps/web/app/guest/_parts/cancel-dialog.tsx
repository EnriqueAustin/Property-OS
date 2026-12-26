'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Notice, Textarea } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import { formatDate } from '../../lib/format';
import type { BookingProps } from './types';

interface Props extends BookingProps {
  open: boolean;
  onClose: () => void;
  onCancelled: () => void;
}

export function CancelDialog({ open, onClose, onCancelled, booking, token, onChange }: Props) {
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const cancel = async () => {
    setWorking(true);
    setError('');
    try {
      await guestRequest('/public/bookings/cancel', { method: 'POST', token, body: { reason: reason.trim() || undefined } });
      onChange({ ...booking, status: 'cancelled', holdExpiresAt: null, canCancel: false, canModify: false, canCheckInOnline: false });
      onCancelled();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'We could not cancel this booking.'));
    }
    setWorking(false);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Cancel this booking?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep booking
          </Button>
          <Button variant="danger" onClick={cancel} loading={working}>
            Cancel booking {booking.referenceNumber}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          You are cancelling booking <strong>{booking.referenceNumber}</strong> at {booking.property.name}, {formatDate(booking.checkIn)} to {formatDate(booking.checkOut)}. This cannot be undone.
          Any refund depends on the cancellation terms you agreed to when you booked.
        </p>
        <Field label="Reason" optional>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}
