'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { CheckRow } from '../_catalog/check-row';
import { signedPercent } from '../_catalog/text';
import { errorText } from '../_catalog/use-load';

export interface RoomTypeLite {
  id: string;
  name: string;
  base_price: number;
}

export interface RatePlan {
  id: string;
  room_type_id: string;
  name: string;
  description: string | null;
  price_modifier_percent: number;
  cancellation_policy: string;
  free_cancellation_days: number;
  includes_breakfast: boolean;
  includes_parking: boolean;
  includes_wifi: boolean;
  is_active: boolean;
}

export const POLICIES: Record<string, string> = {
  flexible: 'Flexible',
  moderate: 'Moderate',
  strict: 'Strict',
  non_refundable: 'Non-refundable',
};

const BLANK = {
  roomTypeId: '',
  name: '',
  description: '',
  percent: '0',
  policy: 'flexible',
  freeDays: '0',
  breakfast: false,
  parking: false,
  wifi: false,
  active: true,
};

interface Props {
  open: boolean;
  propertyId: string;
  roomTypes: RoomTypeLite[];
  plan: RatePlan | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: (plan: RatePlan) => void;
}

export function PlanDialog({ open, propertyId, roomTypes, plan, onClose, onSaved, onDelete }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      plan
        ? {
            roomTypeId: plan.room_type_id,
            name: plan.name,
            description: plan.description ?? '',
            percent: String(Number(plan.price_modifier_percent)),
            policy: plan.cancellation_policy,
            freeDays: String(plan.free_cancellation_days),
            breakfast: plan.includes_breakfast,
            parking: plan.includes_parking,
            wifi: plan.includes_wifi,
            active: plan.is_active,
          }
        : { ...BLANK, roomTypeId: roomTypes[0]?.id ?? '' },
    );
    setError('');
  }, [open, plan, roomTypes]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));
  const base = Number(roomTypes.find((rt) => rt.id === form.roomTypeId)?.base_price ?? 0);
  const percent = Number(form.percent) || 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      room_type_id: form.roomTypeId,
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      price_modifier_percent: percent,
      cancellation_policy: form.policy,
      free_cancellation_days: form.policy === 'non_refundable' ? 0 : Number(form.freeDays) || 0,
      includes_breakfast: form.breakfast,
      includes_parking: form.parking,
      includes_wifi: form.wifi,
      is_active: form.active,
    };
    try {
      if (plan) await api.patch(`/properties/${propertyId}/rate-plans/${plan.id}`, payload);
      else await api.post(`/properties/${propertyId}/rate-plans`, payload);
      onSaved(plan ? `${payload.name} saved.` : `${payload.name} added.`);
    } catch (err) {
      setError(errorText(err, 'The rate plan was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={plan ? `Edit ${plan.name}` : 'Add a rate plan'}
      footer={
        <>
          {plan && (
            <Button variant="quiet" className="text-critical sm:mr-auto" onClick={() => onDelete(plan)}>Delete plan</Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="plan-form" loading={saving}>{plan ? 'Save changes' : 'Add rate plan'}</Button>
        </>
      }
    >
      <form id="plan-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Room type">
          <Select value={form.roomTypeId} onChange={(e) => set({ roomTypeId: e.target.value })} required>
            <option value="" disabled>Choose a room type</option>
            {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
          </Select>
        </Field>
        <Field label="Plan name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} placeholder="Bed and breakfast" /></Field>
        <Field
          label="Change to the nightly price (%)"
          hint={
            base > 0
              ? `${signedPercent(percent)} on ${formatCurrency(base)} is ${formatCurrency(base * (1 + percent / 100))} a night. Use a minus for a discount, like -15.`
              : 'Use a minus for a discount, like -15.'
          }
        >
          <Input type="number" inputMode="decimal" min={-99} max={500} step="any" value={form.percent} onChange={(e) => set({ percent: e.target.value })} required />
        </Field>
        <Field label="Cancellation">
          <Select value={form.policy} onChange={(e) => set({ policy: e.target.value })}>
            {Object.entries(POLICIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {form.policy !== 'non_refundable' && (
          <Field label="Free cancellation until (days before arrival)" hint="Guests see this when they pick the plan. Use 0 for no free-cancellation window.">
            <Input type="number" inputMode="numeric" min={0} max={365} value={form.freeDays} onChange={(e) => set({ freeDays: e.target.value })} />
          </Field>
        )}
        <Field label="What guests read" optional>
          <Input value={form.description} onChange={(e) => set({ description: e.target.value })} maxLength={2000} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Included in the price</legend>
          <CheckRow label="Breakfast" checked={form.breakfast} onChange={(e) => set({ breakfast: e.target.checked })} />
          <CheckRow label="Parking" checked={form.parking} onChange={(e) => set({ parking: e.target.checked })} />
          <CheckRow label="Wi-Fi" checked={form.wifi} onChange={(e) => set({ wifi: e.target.checked })} />
        </fieldset>
        <CheckRow label="Open for booking" hint="Untick to hide this plan from guests without deleting it." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
      </form>
    </Dialog>
  );
}
