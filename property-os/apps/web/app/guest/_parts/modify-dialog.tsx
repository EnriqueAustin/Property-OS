'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Textarea } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { addDays, todayYmd } from '../../lib/dates';
import type { BookingProps, PortalBooking } from './types';

interface Props extends BookingProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ModifyDialog({ open, onClose, onSaved, booking, token, onChange }: Props) {
  const [form, setForm] = useState({
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    guestCount: booking.guestCount,
    specialRequests: booking.specialRequests ?? '',
  });
  const [errors, setErrors] = useState<{ checkIn?: string; checkOut?: string; guestCount?: string }>({});
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const next: typeof errors = {};
    if (!form.checkIn) next.checkIn = 'Choose a check-in date.';
    if (!form.checkOut) next.checkOut = 'Choose a check-out date.';
    else if (form.checkIn && form.checkOut <= form.checkIn) next.checkOut = 'Check-out must be after check-in.';
    if (!(form.guestCount >= 1)) next.guestCount = 'There must be at least 1 guest.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }
    setWorking(true);
    setError('');
    try {
      const updated = await guestRequest<Partial<PortalBooking>>('/public/bookings/modify', {
        method: 'PATCH',
        token,
        body: {
          checkIn: form.checkIn,
          checkOut: form.checkOut,
          guestCount: form.guestCount,
          specialRequests: form.specialRequests.trim() || undefined,
        },
      });
      onChange({
        ...booking,
        checkIn: updated.checkIn || form.checkIn,
        checkOut: updated.checkOut || form.checkOut,
        guestCount: updated.guestCount || form.guestCount,
        totalPrice: updated.totalPrice ?? booking.totalPrice,
        nights: updated.nights ?? booking.nights,
        nightlyRate: updated.nightlyRate ?? booking.nightlyRate,
        specialRequests: form.specialRequests.trim() || booking.specialRequests,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'We could not change this booking.'));
    }
    setWorking(false);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Change your booking"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={save} loading={working}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">Change your dates, number of guests or requests. The price is worked out again for the new dates.</p>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Field label="Check-in" error={errors.checkIn}>
            <Input type="date" value={form.checkIn} min={todayYmd()} onChange={(e) => setForm({ ...form, checkIn: e.target.value })} />
          </Field>
          <Field label="Check-out" error={errors.checkOut}>
            <Input type="date" value={form.checkOut} min={form.checkIn ? addDays(form.checkIn, 1) : todayYmd()} onChange={(e) => setForm({ ...form, checkOut: e.target.value })} />
          </Field>
        </div>
        <Field label="Number of guests" error={errors.guestCount}>
          <Input type="number" inputMode="numeric" min={1} max={20} value={form.guestCount} onChange={(e) => setForm({ ...form, guestCount: parseInt(e.target.value, 10) || 0 })} />
        </Field>
        <Field label="Special requests" optional>
          <Textarea value={form.specialRequests} onChange={(e) => setForm({ ...form, specialRequests: e.target.value })} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}
