'use client';

import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { Button, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { errorText } from '../_catalog/use-load';

interface GuestRecord {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  bookings: { status: string }[];
}

const REASONS = [
  { value: 'guest_request', label: 'The guest asked for it' },
  { value: 'no_longer_needed', label: 'We no longer need it' },
  { value: 'other', label: 'Another reason' },
];
const OPEN_STATUSES = ['pending', 'confirmed', 'checked_in'];

function saveJson(data: unknown, fileName: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function GuestDataRequests({ propertyId, guest, onErase }: { propertyId: string; guest: GuestRecord; onErase: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const alreadyErased = !!guest.email?.endsWith('@anonymised.local');
  const hasOpenBooking = guest.bookings.some((b) => OPEN_STATUSES.includes(b.status));

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await api.get(`/properties/${propertyId}/guests/${guest.id}/data-export`);
      saveJson(data, `guest-data-${guest.id.slice(0, 8)}.json`);
    } catch (err) {
      setError(errorText(err, "The file wasn't made. Try again."));
    }
    setBusy(false);
  };

  return (
    <section aria-label="Personal data" className="space-y-3 border-t border-border pt-4 text-sm">
      <h3 className="text-base font-semibold">Personal data</h3>
      <p className="text-muted">
        A guest may ask for a copy of what you hold about them, or ask you to erase it (POPIA). The copy includes staff notes, so check that they
        don&apos;t mention other people before you send it.
      </p>
      {error && <Notice tone="critical">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Download size={16} aria-hidden />} loading={busy} onClick={download}>
          Download their data
        </Button>
        {!alreadyErased && (
          <Button variant="danger" icon={<Trash2 size={16} aria-hidden />} disabled={hasOpenBooking} onClick={onErase}>
            Erase their data
          </Button>
        )}
      </div>
      {hasOpenBooking && <p className="text-muted">You can erase their data once their open bookings are checked out or cancelled.</p>}
    </section>
  );
}

interface EraseGuestFormProps {
  propertyId: string;
  guest: GuestRecord;
  onCancel: () => void;
  onErased: () => void;
}

export function EraseGuestForm({ propertyId, guest, onCancel, onErased }: EraseGuestFormProps) {
  const [surname, setSurname] = useState('');
  const [reason, setReason] = useState('guest_request');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Some guests are saved with one name only.
  const nameToType = guest.last_name?.trim() || guest.first_name.trim();

  const erase = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/properties/${propertyId}/guests/${guest.id}/erase`, { confirm: surname, reason });
      onErased();
    } catch (err) {
      setError(errorText(err, "The guest's data wasn't erased. Try again."));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={erase} noValidate className="space-y-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="font-medium">Removed</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
            <li>Name, email, phone and ID number</li>
            <li>Requests, notes and messages about them</li>
            <li>Their name on reviews and enquiries</li>
          </ul>
        </div>
        <div>
          <h3 className="font-medium">Kept</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
            <li>Booking dates and rooms</li>
            <li>Payment, refund and invoice amounts, for tax</li>
            <li>Invoice numbers, without their details</li>
          </ul>
        </div>
      </div>
      <p className="text-muted">
        If this guest appears more than once in your list, erase each one. Copies in your accounting software or on booking sites are not touched.
      </p>
      <Field label="Reason">
        <Select value={reason} onChange={(e) => setReason(e.target.value)}>
          {REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </Select>
      </Field>
      <Field label={`Type "${nameToType}" to confirm`} hint="This cannot be undone.">
        <Input autoComplete="off" value={surname} onChange={(e) => setSurname(e.target.value)} />
      </Field>
      {error && <Notice tone="critical">{error}</Notice>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>Keep their data</Button>
        <Button type="submit" variant="danger" loading={busy} disabled={!surname.trim()}>Erase their data</Button>
      </div>
    </form>
  );
}
