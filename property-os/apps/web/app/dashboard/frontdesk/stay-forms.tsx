'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { todayYmd } from '../../lib/dates';
import { formatCurrency } from '../../lib/format';
import { Button, Field, Input, Notice, Select } from '../../components/ui';
import { CheckRow } from '../_catalog/check-row';
import { toNumber } from '../_catalog/text';
import { asList, errorText, useLoad } from '../_catalog/use-load';
import type { BillLine, BoardStay } from './types';
import { LINE_TYPES, isMoneyIn } from './types';

interface FormProps {
  onBack: () => void;
  onSaved: (message: string) => void;
}

function useSave(onSaved: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      onSaved(message);
    } catch (err) {
      setError(errorText(err, 'That was not saved. Try again.'));
      setBusy(false);
    }
  };
  return { busy, error, setError, save };
}

function Shell({ title, submit, danger, busy, error, onBack, onSubmit, children }: {
  title: string;
  submit: string;
  danger?: boolean;
  busy: boolean;
  error: string;
  onBack: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
      {error && <Notice tone="critical">{error}</Notice>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onBack}>Back to the bill</Button>
        <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>{submit}</Button>
      </div>
    </form>
  );
}

export function AddLineForm({ stay, onBack, onSaved }: FormProps & { stay: BoardStay }) {
  const { property } = useAuth();
  const { busy, error, setError, save } = useSave(onSaved);
  const [category, setCategory] = useState('minibar');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [over, setOver] = useState(false);
  const label = LINE_TYPES.find(([value]) => value === category)![1];
  const paying = category === 'payment' || category === 'deposit';

  const submit = () => {
    const value = toNumber(amount);
    const count = toNumber(quantity) ?? 1;
    if (!value || value <= 0) return setError('Fill in an amount above zero.');
    void save(
      () =>
        api.post(`/properties/${property!.id}/frontdesk/folio`, {
          bookingId: stay.id,
          category,
          description: description.trim() || label,
          amount: value,
          quantity: paying ? 1 : count,
          ...(paying && over ? { allowOverpayment: true } : {}),
        }),
      `${label} of ${formatCurrency(value * (paying ? 1 : count), stay.currency)} added.`,
    );
  };

  return (
    <Shell title="Add charge or payment" submit="Add to bill" busy={busy} error={error} onBack={onBack} onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {LINE_TYPES.map(([value, text]) => (
              <option key={value} value={value}>{text}</option>
            ))}
          </Select>
        </Field>
        <Field label="Description" optional>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={paying ? 'Amount in rand' : 'Price each in rand'}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {!paying && (
          <Field label="How many">
            <Input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
        )}
      </div>
      {paying && (
        <CheckRow label="Allow more than is owed" hint="Leaves the guest in credit." checked={over} onChange={(e) => setOver(e.target.checked)} />
      )}
    </Shell>
  );
}

export function RemoveLineForm({ line, onBack, onSaved }: FormProps & { line: BillLine }) {
  const { property } = useAuth();
  const { busy, error, setError, save } = useSave(onSaved);
  const [reason, setReason] = useState('');
  const money = isMoneyIn(line.category);
  const path = `/properties/${property!.id}/frontdesk/folio/${line.id}`;

  const submit = () => {
    if (money && !reason.trim()) return setError('Say why this payment is being removed.');
    void save(
      () => (money ? api.post(`${path}/void`, { reason: reason.trim() }) : api.delete(path)),
      `${line.description} removed.`,
    );
  };

  return (
    <Shell title={`Remove ${line.description}, ${formatCurrency(Number(line.total))}?`} submit="Remove" danger busy={busy} error={error} onBack={onBack} onSubmit={submit}>
      {money ? (
        <Field label="Reason" hint="The line stays on the bill, crossed out, and goes into the activity log.">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : (
        <p className="text-sm">This takes the charge off the guest&apos;s bill.</p>
      )}
    </Shell>
  );
}

interface RoomOption {
  id: string;
  name: string;
  is_active?: boolean;
  room_type?: { name: string };
}

export function MoveForm({ stay, onBack, onSaved }: FormProps & { stay: BoardStay }) {
  const { property } = useAuth();
  const { busy, error, setError, save } = useSave(onSaved);
  const rooms = useLoad(async (id) => asList(await api.get<RoomOption[] | { data: RoomOption[] }>(`/properties/${id}/rooms`)));
  const [roomId, setRoomId] = useState('');
  const [reprice, setReprice] = useState(false);
  const options = (rooms.data ?? []).filter((r) => r.is_active !== false && r.id !== stay.roomId);

  const submit = () => {
    const room = options.find((r) => r.id === roomId);
    if (!room) return setError('Choose the new room.');
    void save(
      () => api.post(`/properties/${property!.id}/frontdesk/bookings/${stay.id}/move`, { roomId, reprice }),
      `${stay.guestName} is now in ${room.name}.`,
    );
  };

  return (
    <Shell title="Move to another room" submit="Move guest" busy={busy} error={error || rooms.error} onBack={onBack} onSubmit={submit}>
      <Field label="New room" hint="We check that it is free for the nights before moving anyone.">
        <Select value={roomId} disabled={rooms.loading} onChange={(e) => setRoomId(e.target.value)}>
          <option value="">Choose a room</option>
          {options.map((r) => (
            <option key={r.id} value={r.id}>{r.name}{r.room_type ? `, ${r.room_type.name}` : ''}</option>
          ))}
        </Select>
      </Field>
      <CheckRow label="Change to the new room's price" hint="Leave this off to keep the price the guest agreed to." checked={reprice} onChange={(e) => setReprice(e.target.checked)} />
    </Shell>
  );
}

export function RequestForm({ stay, onBack, onSaved }: FormProps & { stay: BoardStay }) {
  const { property } = useAuth();
  const { busy, error, setError, save } = useSave(onSaved);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('normal');

  const submit = () => {
    if (!title.trim()) return setError('Say what is needed.');
    void save(
      () =>
        api.post(`/properties/${property!.id}/housekeeping`, {
          task_type: 'custom',
          title: title.trim(),
          priority,
          due_date: todayYmd(),
          booking_id: stay.id,
          room_id: stay.roomId,
        }),
      'Housekeeping has the request.',
    );
  };

  return (
    <Shell title="Ask housekeeping" submit="Send request" busy={busy} error={error} onBack={onBack} onSubmit={submit}>
      <Field label="What is needed" hint="For example, two extra towels.">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="How soon">
        <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="urgent">Now</option>
          <option value="high">Soon</option>
          <option value="normal">Today</option>
          <option value="low">When there is time</option>
        </Select>
      </Field>
    </Shell>
  );
}
