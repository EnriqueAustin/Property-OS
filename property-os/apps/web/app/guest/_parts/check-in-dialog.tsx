'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Textarea } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import { formatTime } from '../../lib/format';
import type { BookingProps } from './types';

interface Props extends BookingProps {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}

export function CheckInDialog({ open, onClose, onDone, booking, token, onChange }: Props) {
  const [form, setForm] = useState({ expectedArrivalTime: '', vehicleRegistration: '', numVehicles: 0, dietaryRequirements: '', specialRequests: '', idNumber: '' });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setWorking(true);
    setError('');
    try {
      await guestRequest('/public/bookings/check-in', {
        method: 'POST',
        token,
        body: {
          expectedArrivalTime: form.expectedArrivalTime || undefined,
          vehicleRegistration: form.vehicleRegistration.trim() || undefined,
          numVehicles: form.numVehicles || undefined,
          dietaryRequirements: form.dietaryRequirements.trim() || undefined,
          specialRequests: form.specialRequests.trim() || undefined,
          idNumber: form.idNumber.trim() || undefined,
        },
      });
      onChange({
        ...booking,
        canCheckInOnline: false,
        onlineCheckIn: {
          completed: true,
          completedAt: new Date().toISOString(),
          expectedArrivalTime: form.expectedArrivalTime || null,
          vehicleRegistration: form.vehicleRegistration.trim() || null,
          numVehicles: form.numVehicles || null,
          dietaryRequirements: form.dietaryRequirements.trim() || null,
        },
      });
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'We could not complete your check-in.'));
    }
    setWorking(false);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Check in online"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Later
          </Button>
          <Button onClick={submit} loading={working}>
            Complete check-in
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">Share your arrival details with {booking.property.name} so they are ready for you. Every field is optional.</p>
        <Field label="Expected arrival time" optional hint={`Check-in is from ${formatTime(booking.property.checkInTime || '14:00')}.`}>
          <Input type="time" value={form.expectedArrivalTime} onChange={(e) => setForm({ ...form, expectedArrivalTime: e.target.value })} />
        </Field>
        <Field label="ID or passport number" optional>
          <Input value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value })} autoComplete="off" />
        </Field>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Field label="Vehicle registration" optional>
            <Input value={form.vehicleRegistration} onChange={(e) => setForm({ ...form, vehicleRegistration: e.target.value.toUpperCase() })} placeholder="CA 123-456" autoCapitalize="characters" />
          </Field>
          <Field label="Number of vehicles" optional>
            <Input type="number" inputMode="numeric" min={0} max={10} value={form.numVehicles || ''} onChange={(e) => setForm({ ...form, numVehicles: parseInt(e.target.value, 10) || 0 })} />
          </Field>
        </div>
        <Field label="Dietary requirements" optional>
          <Input value={form.dietaryRequirements} onChange={(e) => setForm({ ...form, dietaryRequirements: e.target.value })} placeholder="Vegetarian, halal, allergies" />
        </Field>
        <Field label="Anything else" optional>
          <Textarea value={form.specialRequests} onChange={(e) => setForm({ ...form, specialRequests: e.target.value })} rows={2} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}
