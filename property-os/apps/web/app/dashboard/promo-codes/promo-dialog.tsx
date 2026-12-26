'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { toNumber } from '../_catalog/text';
import { errorText } from '../_catalog/use-load';

export interface Promo {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  valid_from: string | null;
  valid_to: string | null;
  usage_limit: number | null;
  usage_count: number;
  min_nights: number | null;
  min_amount: number | null;
  is_active: boolean;
}

const BLANK = { code: '', description: '', type: 'percentage', value: '10', from: '', to: '', limit: '', nights: '', amount: '', active: true };

interface Props {
  open: boolean;
  propertyId: string;
  promo: Promo | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: (promo: Promo) => void;
}

export function PromoDialog({ open, propertyId, promo, onClose, onSaved, onDelete }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      promo
        ? {
            code: promo.code,
            description: promo.description ?? '',
            type: promo.discount_type,
            value: String(Number(promo.discount_value)),
            from: promo.valid_from?.slice(0, 10) ?? '',
            to: promo.valid_to?.slice(0, 10) ?? '',
            limit: promo.usage_limit ? String(promo.usage_limit) : '',
            nights: promo.min_nights ? String(promo.min_nights) : '',
            amount: promo.min_amount ? String(Number(promo.min_amount)) : '',
            active: promo.is_active,
          }
        : BLANK,
    );
    setError('');
  }, [open, promo]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));
  const percent = form.type === 'percentage';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      description: form.description.trim() || undefined,
      discountType: form.type,
      discountValue: Number(form.value),
      validFrom: form.from || undefined,
      validTo: form.to || undefined,
      usageLimit: toNumber(form.limit),
      minNights: toNumber(form.nights),
      minAmount: toNumber(form.amount),
    };
    try {
      if (promo) await api.patch(`/properties/${propertyId}/promo-codes/${promo.id}`, { ...payload, isActive: form.active });
      else await api.post(`/properties/${propertyId}/promo-codes`, { ...payload, code: form.code.trim().toUpperCase() });
      onSaved(promo ? `${promo.code} saved.` : `${form.code.trim().toUpperCase()} added.`);
    } catch (err) {
      setError(errorText(err, 'The code was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={promo ? `Edit ${promo.code}` : 'Add a promo code'}
      footer={
        <>
          {promo && <Button variant="quiet" className="text-critical sm:mr-auto" onClick={() => onDelete(promo)}>Delete code</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="promo-form" loading={saving}>{promo ? 'Save changes' : 'Add promo code'}</Button>
        </>
      }
    >
      <form id="promo-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Code" hint={promo ? 'A code cannot be renamed. Add a new one instead.' : 'Letters, numbers, hyphens and underscores. Guests type this in.'}>
          <Input
            value={form.code}
            onChange={(e) => set({ code: e.target.value.toUpperCase() })}
            required
            readOnly={!!promo}
            maxLength={50}
            pattern="[A-Z0-9_\-]+"
            placeholder="WINTER10"
            autoCapitalize="characters"
          />
        </Field>
        <Field label="Note for yourself" optional><Input value={form.description} onChange={(e) => set({ description: e.target.value })} maxLength={200} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Takes off">
            <Select value={form.type} onChange={(e) => set({ type: e.target.value })}>
              <option value="percentage">A percentage</option>
              <option value="fixed">A fixed amount</option>
            </Select>
          </Field>
          <Field label={percent ? 'Percentage off' : 'Rand off'}>
            <Input type="number" inputMode="decimal" min={0} max={percent ? 100 : undefined} step="any" value={form.value} onChange={(e) => set({ value: e.target.value })} required />
          </Field>
          <Field label="Works from" optional><Input type="date" value={form.from} onChange={(e) => set({ from: e.target.value })} /></Field>
          <Field label="Works until" optional><Input type="date" min={form.from || undefined} value={form.to} onChange={(e) => set({ to: e.target.value })} /></Field>
          <Field label="Most uses" optional hint="Leave empty for no limit.">
            <Input type="number" inputMode="numeric" min={1} value={form.limit} onChange={(e) => set({ limit: e.target.value })} />
          </Field>
          <Field label="Fewest nights" optional>
            <Input type="number" inputMode="numeric" min={1} value={form.nights} onChange={(e) => set({ nights: e.target.value })} />
          </Field>
          <Field label="Smallest booking (rand)" optional>
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
        </div>
        {promo && <CheckRow label="Working" hint="Untick to pause the code without deleting it." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />}
      </form>
    </Dialog>
  );
}
