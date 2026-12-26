'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { CHANNELS, errorText } from './types';
import type { Enquiry, EnquiryDetail, RoomTypeRef } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (enquiry: EnquiryDetail) => void;
  roomTypes: RoomTypeRef[] | null;
  roomTypesError?: string;
  /** Present when editing; absent when taking a new enquiry. */
  enquiry?: Enquiry;
}

const blank = (v: string) => v.trim();

function initial(enquiry?: Enquiry) {
  return {
    guestName: enquiry?.guestName ?? '',
    channel: enquiry?.channel ?? 'phone',
    phone: enquiry?.phone ?? '',
    email: enquiry?.email ?? '',
    checkIn: enquiry?.checkIn ?? '',
    checkOut: enquiry?.checkOut ?? '',
    guestCount: enquiry?.guestCount ? String(enquiry.guestCount) : '',
    roomTypeId: enquiry?.roomType?.id ?? '',
    message: enquiry?.message ?? '',
    followUpOn: enquiry?.followUpOn ?? '',
  };
}

export function EnquiryFormDialog(props: Props) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title={props.enquiry ? 'Edit enquiry' : 'New enquiry'} wide>
      {props.open && <EnquiryForm {...props} />}
    </Dialog>
  );
}

function EnquiryForm({ onClose, onSaved, roomTypes, roomTypesError, enquiry }: Props) {
  const { property } = useAuth();
  const [form, setForm] = useState(() => initial(enquiry));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const editing = !!enquiry;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;
    if (!blank(form.guestName)) return setError('Add the guest’s name.');
    if (form.checkIn && form.checkOut && form.checkOut <= form.checkIn) return setError('The check-out date must be after check-in.');
    // Editing clears a blank field with null; a new enquiry just leaves it out.
    const empty = editing ? null : undefined;
    const text = (v: string) => (blank(v) ? blank(v) : empty);
    const body = {
      guestName: blank(form.guestName),
      channel: form.channel,
      phone: text(form.phone),
      email: text(form.email),
      checkIn: form.checkIn || empty,
      checkOut: form.checkOut || empty,
      guestCount: form.guestCount ? Number(form.guestCount) : empty,
      roomTypeId: form.roomTypeId || empty,
      message: text(form.message),
      followUpOn: form.followUpOn || empty,
    };
    setBusy(true);
    setError('');
    try {
      const saved = enquiry
        ? await api.patch<EnquiryDetail>(`/properties/${property.id}/enquiries/${enquiry.id}`, body)
        : await api.post<EnquiryDetail>(`/properties/${property.id}/enquiries`, body);
      onSaved(saved);
    } catch (err) {
      setError(errorText(err, "The enquiry wasn't saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <Notice tone="critical" className="sm:col-span-2">{error}</Notice>}
        <Field label="Guest name">
          <Input value={form.guestName} onChange={set('guestName')} autoComplete="off" required autoFocus={!editing} />
        </Field>
        <Field label="How they got in touch">
          <Select value={form.channel} onChange={set('channel')}>
            {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="Phone" optional>
          <Input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} autoComplete="off" />
        </Field>
        <Field label="Email" optional>
          <Input type="email" inputMode="email" value={form.email} onChange={set('email')} autoComplete="off" />
        </Field>
        <Field label="Check-in" optional>
          <Input type="date" value={form.checkIn} onChange={set('checkIn')} />
        </Field>
        <Field label="Check-out" optional>
          <Input type="date" value={form.checkOut} min={form.checkIn || undefined} onChange={set('checkOut')} />
        </Field>
        <Field label="Guests" optional>
          <Input type="number" inputMode="numeric" min={1} max={100} value={form.guestCount} onChange={set('guestCount')} />
        </Field>
        <Field label="Room type" optional error={roomTypesError}>
          <Select value={form.roomTypeId} onChange={set('roomTypeId')} disabled={!roomTypes}>
            <option value="">Not sure yet</option>
            {roomTypes?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label="What they asked" optional className="sm:col-span-2">
          <Textarea value={form.message} onChange={set('message')} maxLength={4000} />
        </Field>
        {editing && (
          <Field label="Follow up on" optional hint="The enquiry is flagged on this day." className="sm:col-span-2">
            <Input type="date" value={form.followUpOn} onChange={set('followUpOn')} />
          </Field>
        )}
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={busy}>{editing ? 'Save changes' : 'Save enquiry'}</Button>
      </div>
    </form>
  );
}
