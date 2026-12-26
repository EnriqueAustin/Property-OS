'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatCurrency } from '../../lib/format';
import { errorText } from '../_catalog/use-load';
import { FEED_ONLY_SOURCES, SOURCES } from './types';

interface RoomOption {
  id: string;
  name: string;
  room_type?: { name: string; base_price: number } | null;
}

const EMPTY = { roomId: '', checkIn: '', checkOut: '', source: 'phone', guestCount: '2', firstName: '', lastName: '', email: '', phone: '', country: '', specialRequests: '', internalNotes: '' };

export function BookingFormDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="New booking" wide>
      {open && <BookingForm onClose={onClose} onCreated={onCreated} />}
    </Dialog>
  );
}

function BookingForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { property } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [rooms, setRooms] = useState<RoomOption[] | null>(null);
  const [roomsError, setRoomsError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!property) return;
    let live = true;
    api
      .get<RoomOption[]>(`/properties/${property.id}/rooms`)
      .then((r) => live && setRooms(Array.isArray(r) ? r : []))
      .catch((err) => live && setRoomsError(errorText(err, "Rooms didn't load.")));
    return () => {
      live = false;
    };
  }, [property]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;
    if (!form.roomId) return setError('Choose a room.');
    if (!form.checkIn || !form.checkOut) return setError('Add the check-in and check-out dates.');
    if (form.checkOut <= form.checkIn) return setError('The check-out date must be after check-in.');
    if (!form.firstName.trim() || !form.lastName.trim()) return setError('Add the guest’s first and last name.');
    setBusy(true);
    setError('');
    try {
      const created = await api.post<{ id: string }>(`/properties/${property.id}/bookings/create`, {
        propertyId: property.id,
        roomId: form.roomId,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        source: form.source,
        guestCount: Number(form.guestCount) || 1,
        specialRequests: form.specialRequests.trim() || undefined,
        internalNotes: form.internalNotes.trim() || undefined,
        guest: {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim() || undefined,
          phone: form.phone.trim() || undefined,
          country: form.country.trim() || undefined,
        },
      });
      onCreated(created.id);
    } catch (err) {
      setError(errorText(err, "The booking wasn't created."));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <Notice tone="critical" className="sm:col-span-2">{error}</Notice>}
        <Field label="First name"><Input value={form.firstName} onChange={set('firstName')} autoComplete="off" /></Field>
        <Field label="Last name"><Input value={form.lastName} onChange={set('lastName')} autoComplete="off" /></Field>
        <Field label="Phone" optional><Input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} autoComplete="off" /></Field>
        <Field label="Email" optional><Input type="email" inputMode="email" value={form.email} onChange={set('email')} autoComplete="off" /></Field>
        <Field label="Room" error={roomsError} className="sm:col-span-2">
          <Select value={form.roomId} onChange={set('roomId')} disabled={!rooms}>
            <option value="">{rooms ? 'Choose a room' : 'Loading rooms'}</option>
            {rooms?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}{r.room_type ? `, ${r.room_type.name}, ${formatCurrency(Number(r.room_type.base_price))} a night` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Check-in"><Input type="date" value={form.checkIn} onChange={set('checkIn')} /></Field>
        <Field label="Check-out"><Input type="date" value={form.checkOut} min={form.checkIn || undefined} onChange={set('checkOut')} /></Field>
        <Field label="Guests"><Input type="number" inputMode="numeric" min={1} value={form.guestCount} onChange={set('guestCount')} /></Field>
        <Field label="Where it came from">
          <Select value={form.source} onChange={set('source')}>
            {SOURCES.filter((s) => !FEED_ONLY_SOURCES.includes(s.value)).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Country" optional><Input value={form.country} onChange={set('country')} placeholder="South Africa" /></Field>
        <Field label="Guest requests" optional><Textarea rows={2} value={form.specialRequests} onChange={set('specialRequests')} /></Field>
        <Field label="Notes for staff" optional className="sm:col-span-2"><Textarea rows={2} value={form.internalNotes} onChange={set('internalNotes')} /></Field>
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={busy}>Create booking</Button>
      </div>
    </form>
  );
}
