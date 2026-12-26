'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { toNumber } from '../_catalog/text';
import { errorText } from '../_catalog/use-load';
import type { RoomTypeLite } from './rule-text';

export interface Season {
  id: string;
  name: string;
  room_type_id: string | null;
  start_date: string;
  end_date: string;
  price_override: number | null;
  price_modifier: number | null;
  min_stay: number | null;
  max_stay: number | null;
  closed_to_arrival: boolean;
  closed_to_departure: boolean;
  stop_sell: boolean;
  is_active: boolean;
}

const BLANK = {
  name: '', roomTypeId: '', from: '', to: '', priceMode: 'normal', price: '', percent: '',
  minStay: '', maxStay: '', noArrivals: false, noDepartures: false, closed: false, active: true,
};

interface Props {
  open: boolean;
  propertyId: string;
  roomTypes: RoomTypeLite[];
  season: Season | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: (season: Season) => void;
}

export function SeasonDialog({ open, propertyId, roomTypes, season, onClose, onSaved, onDelete }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      season
        ? {
            name: season.name,
            roomTypeId: season.room_type_id ?? '',
            from: season.start_date.slice(0, 10),
            to: season.end_date.slice(0, 10),
            priceMode: season.price_override != null ? 'fixed' : season.price_modifier != null ? 'percent' : 'normal',
            price: season.price_override != null ? String(Number(season.price_override)) : '',
            percent: season.price_modifier != null ? String(Number(season.price_modifier)) : '',
            minStay: season.min_stay ? String(season.min_stay) : '',
            maxStay: season.max_stay ? String(season.max_stay) : '',
            noArrivals: season.closed_to_arrival,
            noDepartures: season.closed_to_departure,
            closed: season.stop_sell,
            active: season.is_active,
          }
        : BLANK,
    );
    setError('');
  }, [open, season]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const price = form.priceMode === 'fixed' ? toNumber(form.price) : undefined;
    const percent = form.priceMode === 'percent' ? toNumber(form.percent) : undefined;
    const clear = season ? null : undefined;
    const payload = {
      name: form.name.trim(),
      room_type_id: form.roomTypeId || clear,
      start_date: form.from,
      end_date: form.to,
      price_override: price ?? clear,
      price_modifier: percent ?? clear,
      min_stay: toNumber(form.minStay) ?? clear,
      max_stay: toNumber(form.maxStay) ?? clear,
      closed_to_arrival: form.noArrivals,
      closed_to_departure: form.noDepartures,
      stop_sell: form.closed,
      is_active: form.active,
    };
    try {
      if (season) await api.patch(`/properties/${propertyId}/rate-periods/${season.id}`, payload);
      else await api.post(`/properties/${propertyId}/rate-periods`, payload);
      onSaved(season ? `${payload.name} saved.` : `${payload.name} added.`);
    } catch (err) {
      setError(errorText(err, 'The season was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={season ? `Edit ${season.name}` : 'Add a season or stay limit'}
      footer={
        <>
          {season && <Button variant="quiet" className="text-critical sm:mr-auto" onClick={() => onDelete(season)}>Delete</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="season-form" loading={saving}>{season ? 'Save changes' : 'Add to calendar'}</Button>
        </>
      }
    >
      <form id="season-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} placeholder="December holidays" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First night"><Input type="date" value={form.from} onChange={(e) => set({ from: e.target.value })} required /></Field>
          <Field label="Last night"><Input type="date" min={form.from || undefined} value={form.to} onChange={(e) => set({ to: e.target.value })} required /></Field>
        </div>
        <Field label="Room type">
          <Select value={form.roomTypeId} onChange={(e) => set({ roomTypeId: e.target.value })}>
            <option value="">All room types</option>
            {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
          </Select>
        </Field>
        <Field label="Price on these nights">
          <Select value={form.priceMode} onChange={(e) => set({ priceMode: e.target.value })}>
            <option value="normal">No change</option>
            <option value="fixed">A set price per night</option>
            <option value="percent">Raise or lower by a percentage</option>
          </Select>
        </Field>
        {form.priceMode === 'fixed' && (
          <Field label="Price per night (rand)"><Input type="number" inputMode="decimal" min={0} step="0.01" value={form.price} onChange={(e) => set({ price: e.target.value })} required /></Field>
        )}
        {form.priceMode === 'percent' && (
          <Field label="Change (%)" hint="40 adds 40%. -20 takes off 20%."><Input type="number" inputMode="decimal" min={-99} max={500} step="any" value={form.percent} onChange={(e) => set({ percent: e.target.value })} required /></Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fewest nights" optional><Input type="number" inputMode="numeric" min={1} max={365} value={form.minStay} onChange={(e) => set({ minStay: e.target.value })} /></Field>
          <Field label="Most nights" optional><Input type="number" inputMode="numeric" min={1} max={365} value={form.maxStay} onChange={(e) => set({ maxStay: e.target.value })} /></Field>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">On these nights</legend>
          <CheckRow label="No check-ins" checked={form.noArrivals} onChange={(e) => set({ noArrivals: e.target.checked })} />
          <CheckRow label="No check-outs" checked={form.noDepartures} onChange={(e) => set({ noDepartures: e.target.checked })} />
          <CheckRow label="Closed to new bookings" hint="Guests cannot book these nights at all." checked={form.closed} onChange={(e) => set({ closed: e.target.checked })} />
        </fieldset>
        <CheckRow label="Working" hint="Untick to pause it without deleting it." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
      </form>
    </Dialog>
  );
}
