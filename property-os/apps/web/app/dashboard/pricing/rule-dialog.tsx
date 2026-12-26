'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { errorText } from '../_catalog/use-load';
import { RULE_TYPES, ruleSentence, type PricingRule, type RoomTypeLite } from './rule-text';

const BLANK = { name: '', type: 'weekend', direction: 'add', amount: '10', roomTypeId: '', days: '3', nights: '7', threshold: '70', priority: '0', active: true };

interface Props {
  open: boolean;
  propertyId: string;
  roomTypes: RoomTypeLite[];
  rule: PricingRule | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete: (rule: PricingRule) => void;
}

export function RuleDialog({ open, propertyId, roomTypes, rule, onClose, onSaved, onDelete }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      rule
        ? {
            name: rule.name,
            type: rule.rule_type,
            direction: Number(rule.modifier_percent) < 0 ? 'off' : 'add',
            amount: String(Math.abs(Number(rule.modifier_percent))),
            roomTypeId: rule.room_type_id ?? '',
            days: String(rule.days_before_checkin ?? 3),
            nights: String(rule.min_nights ?? 7),
            threshold: String(rule.occupancy_threshold_percent ?? 70),
            priority: String(rule.priority),
            active: rule.is_active,
          }
        : BLANK,
    );
    setError('');
  }, [open, rule]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));
  const percent = (form.direction === 'off' ? -1 : 1) * (Number(form.amount) || 0);
  const draft = {
    rule_type: form.type,
    modifier_percent: percent,
    days_before_checkin: Number(form.days),
    min_nights: Number(form.nights),
    occupancy_threshold_percent: Number(form.threshold),
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      rule_type: form.type,
      modifier_percent: percent,
      priority: Number(form.priority) || 0,
      is_active: form.active,
    };
    if (form.type === 'last_minute' || form.type === 'early_bird') payload.days_before_checkin = draft.days_before_checkin;
    if (form.type === 'length_of_stay') payload.min_nights = draft.min_nights;
    if (form.type === 'occupancy') payload.occupancy_threshold_percent = draft.occupancy_threshold_percent;
    try {
      if (rule) {
        await api.patch(`/properties/${propertyId}/pricing-rules/${rule.id}`, { ...payload, room_type_id: form.roomTypeId || null });
      } else {
        if (form.roomTypeId) payload.room_type_id = form.roomTypeId;
        await api.post(`/properties/${propertyId}/pricing-rules`, payload);
      }
      onSaved(rule ? `${payload.name} saved.` : `${payload.name} added.`);
    } catch (err) {
      setError(errorText(err, 'The rule was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={rule ? `Edit ${rule.name}` : 'Add a pricing rule'}
      footer={
        <>
          {rule && <Button variant="quiet" className="text-critical sm:mr-auto" onClick={() => onDelete(rule)}>Delete rule</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="rule-form" loading={saving}>{rule ? 'Save changes' : 'Add rule'}</Button>
        </>
      }
    >
      <form id="rule-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Name" hint="For you only, such as “Long stay discount”."><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <Field label="Applies to">
          <Select value={form.type} onChange={(e) => set({ type: e.target.value })}>
            {Object.entries(RULE_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {form.type === 'length_of_stay' && (
          <Field label="Fewest nights"><Input type="number" inputMode="numeric" min={1} max={365} value={form.nights} onChange={(e) => set({ nights: e.target.value })} required /></Field>
        )}
        {(form.type === 'early_bird' || form.type === 'last_minute') && (
          <Field label={form.type === 'early_bird' ? 'Days before arrival, or more' : 'Days before arrival, or fewer'}>
            <Input type="number" inputMode="numeric" min={0} max={1095} value={form.days} onChange={(e) => set({ days: e.target.value })} required />
          </Field>
        )}
        {form.type === 'occupancy' && (
          <Field label="Rooms booked that night, or more (%)" hint="Share of your rooms of that type already booked.">
            <Input type="number" inputMode="numeric" min={0} max={100} value={form.threshold} onChange={(e) => set({ threshold: e.target.value })} required />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Price">
            <Select value={form.direction} onChange={(e) => set({ direction: e.target.value })}>
              <option value="add">Goes up</option>
              <option value="off">Comes down</option>
            </Select>
          </Field>
          <Field label="By (%)">
            <Input type="number" inputMode="decimal" min={0} max={form.direction === 'off' ? 100 : 500} step="any" value={form.amount} onChange={(e) => set({ amount: e.target.value })} required />
          </Field>
        </div>
        <Notice tone="info">{ruleSentence(draft)}</Notice>
        <Field label="Room type">
          <Select value={form.roomTypeId} onChange={(e) => set({ roomTypeId: e.target.value })}>
            <option value="">All room types</option>
            {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
          </Select>
        </Field>
        <Field label="Priority" hint="Higher numbers are applied first. It only matters when two long-stay rules tie.">
          <Input type="number" inputMode="numeric" min={0} max={1000} value={form.priority} onChange={(e) => set({ priority: e.target.value })} />
        </Field>
        <CheckRow label="Working" hint="Untick to pause the rule without deleting it." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
      </form>
    </Dialog>
  );
}
