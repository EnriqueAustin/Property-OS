'use client';

import { useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { errorText } from '../_catalog/use-load';

export interface DeskStay {
  id: string;
  guestName: string;
  room: string | null;
  /** null when this user may not see money. */
  balance: number | null;
  roomReady?: boolean;
  idOnFile?: boolean;
}

interface StayDialogProps {
  stay: DeskStay;
  onClose: () => void;
  onDone: (message: string) => void;
}

const ID_LABEL: Record<string, string> = {
  sa_id: 'SA ID number',
  passport: 'Passport number',
  drivers_license: 'Licence number',
};

export function CheckInDialog({ stay, onClose, onDone }: StayDialogProps) {
  const { property } = useAuth();
  const [idType, setIdType] = useState('sa_id');
  const [idNumber, setIdNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [missing, setMissing] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!idNumber.trim() && !stay.idOnFile) {
      setMissing(`Fill in the ${ID_LABEL[idType]!.replace(/^[PL]/, (c) => c.toLowerCase())}.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.patch(`/properties/${property!.id}/bookings/${stay.id}/status`, {
        status: 'checked_in',
        ...(idNumber.trim() ? { idType, idNumber: idNumber.trim() } : {}),
        checkInNotes: notes.trim() || undefined,
      });
      onDone(`${stay.guestName} is checked in.`);
    } catch (err) {
      setError(errorText(err, 'The check-in was not saved. Try again.'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Check in ${stay.guestName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not yet</Button>
          <Button loading={busy} onClick={submit}>Check in</Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">{stay.room ?? 'No room assigned yet'}</p>
        {stay.roomReady === false && <Notice tone="attention">This room still has a cleaning task open.</Notice>}
        {!!stay.balance && stay.balance > 0 && (
          <Notice tone="attention">{formatCurrency(stay.balance)} is still owed on this booking.</Notice>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ID type">
            <Select value={idType} onChange={(e) => setIdType(e.target.value)}>
              <option value="sa_id">SA ID</option>
              <option value="passport">Passport</option>
              <option value="drivers_license">Driver&apos;s licence</option>
            </Select>
          </Field>
          <Field
            label={ID_LABEL[idType]}
            optional={stay.idOnFile}
            error={missing}
            hint={stay.idOnFile ? 'The guest checked in online.' : 'Kept for your guest register.'}
          >
            <Input
              autoComplete="off"
              value={idNumber}
              onChange={(e) => {
                setIdNumber(e.target.value);
                setMissing('');
              }}
            />
          </Field>
        </div>
        <Field label="Note" optional>
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}

export function CheckOutDialog({ stay, onClose, onDone }: StayDialogProps) {
  const { property } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The server is the judge of what is owed: a user without money access learns of a balance only from its refusal.
  const [refused, setRefused] = useState(false);
  const owes = (stay.balance ?? 0) > 0 || refused;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.patch(`/properties/${property!.id}/bookings/${stay.id}/status`, {
        status: 'checked_out',
        ...(owes ? { force: true } : {}),
      });
      onDone(`${stay.guestName} is checked out.`);
    } catch (err) {
      const message = errorText(err, 'The check-out was not saved. Try again.');
      if (/outstanding balance/i.test(message)) setRefused(true);
      else setError(message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Check out ${stay.guestName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not yet</Button>
          <Button variant={owes ? 'danger' : 'primary'} loading={busy} onClick={submit}>
            {owes ? 'Check out unpaid' : 'Check out'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p>{stay.room ?? 'No room'}. If the guest is leaving early, the remaining nights are freed and the total stays the same.</p>
        {owes && (
          <Notice tone="attention">
            {stay.balance ? `${formatCurrency(stay.balance)} is still owed.` : 'This booking still has money owing.'} Take the
            payment first, or check out and collect it later.
          </Notice>
        )}
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}
