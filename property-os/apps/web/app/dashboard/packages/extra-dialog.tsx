'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { errorText } from '../_catalog/use-load';

export interface Extra {
  id: string;
  name: string;
  description: string | null;
  price: number;
  pricing_type: 'fixed' | 'per_night' | 'per_guest' | 'per_guest_per_night';
  category: string | null;
  is_active: boolean;
  available_at_booking: boolean;
  available_at_checkin: boolean;
}

export const PRICING: Record<string, string> = {
  fixed: 'Once per stay',
  per_night: 'Per night',
  per_guest: 'Per guest',
  per_guest_per_night: 'Per guest per night',
};

const BLANK = { name: '', category: '', description: '', price: '', pricingType: 'fixed', atBooking: true, atCheckin: true, active: true };

interface Props {
  open: boolean;
  propertyId: string;
  extra: Extra | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: (extra: Extra) => void;
}

export function ExtraDialog({ open, propertyId, extra, onClose, onSaved, onDelete }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      extra
        ? {
            name: extra.name,
            category: extra.category ?? '',
            description: extra.description ?? '',
            price: String(Number(extra.price)),
            pricingType: extra.pricing_type,
            atBooking: extra.available_at_booking,
            atCheckin: extra.available_at_checkin,
            active: extra.is_active,
          }
        : BLANK,
    );
    setError('');
  }, [open, extra]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      price: Number(form.price),
      pricingType: form.pricingType,
      category: form.category.trim() || undefined,
      availableAtBooking: form.atBooking,
      availableAtCheckin: form.atCheckin,
    };
    try {
      if (extra) await api.patch(`/properties/${propertyId}/packages/${extra.id}`, { ...payload, isActive: form.active });
      else await api.post(`/properties/${propertyId}/packages`, payload);
      onSaved(extra ? `${payload.name} saved.` : `${payload.name} added.`);
    } catch (err) {
      setError(errorText(err, 'The extra was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={extra ? `Edit ${extra.name}` : 'Add an extra'}
      footer={
        <>
          {extra && <Button variant="quiet" className="text-critical sm:mr-auto" onClick={() => onDelete(extra)}>Delete extra</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="extra-form" loading={saving}>{extra ? 'Save changes' : 'Add extra'}</Button>
        </>
      }
    >
      <form id="extra-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required placeholder="Breakfast tray" /></Field>
        <Field label="Category" optional hint="Groups extras on the booking page, such as Food or Activities.">
          <Input value={form.category} onChange={(e) => set({ category: e.target.value })} />
        </Field>
        <Field label="What guests read" optional><Textarea value={form.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Price (rand)">
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={form.price} onChange={(e) => set({ price: e.target.value })} required />
          </Field>
          <Field label="Charged">
            <Select value={form.pricingType} onChange={(e) => set({ pricingType: e.target.value })}>
              {Object.entries(PRICING).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Guests can add it</legend>
          <CheckRow label="When they book" checked={form.atBooking} onChange={(e) => set({ atBooking: e.target.checked })} />
          <CheckRow label="At check-in" checked={form.atCheckin} onChange={(e) => set({ atCheckin: e.target.checked })} />
        </fieldset>
        {extra && <CheckRow label="Offered" hint="Untick to stop offering it without deleting it." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />}
      </form>
    </Dialog>
  );
}
