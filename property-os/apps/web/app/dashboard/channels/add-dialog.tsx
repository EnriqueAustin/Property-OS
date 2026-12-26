'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { toNumber } from '../_catalog/text';
import { errorText } from '../_catalog/use-load';
import { SOURCES } from './types';

const BLANK = { type: 'airbnb', name: 'Airbnb calendar', url: '', every: '15', commission: '', markup: '' };

interface Props {
  open: boolean;
  propertyId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function AddDialog({ open, propertyId, onClose, onSaved }: Props) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm(BLANK);
      setError('');
    }
  }, [open]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/properties/${propertyId}/channels`, {
        type: form.type,
        name: form.name.trim(),
        icalImportUrl: form.url.trim() || undefined,
        syncIntervalMinutes: Number(form.every),
        commissionPercent: toNumber(form.commission),
        rateMarkupPercent: toNumber(form.markup),
      });
      onSaved(`${form.name.trim()} added. Link it to a room type next.`);
    } catch (err) {
      setError(errorText(err, 'The calendar feed was not added.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a calendar feed"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="channel-form" loading={saving}>Add calendar feed</Button>
        </>
      }
    >
      <form id="channel-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <p className="text-sm text-muted">This swaps booked nights with another site so you are not double booked. It does not carry prices.</p>
        <Field label="Where is the calendar from?">
          <Select
            value={form.type}
            onChange={(e) => set({ type: e.target.value, name: e.target.value === 'ical' ? '' : `${SOURCES[e.target.value]} calendar` })}
          >
            {Object.entries(SOURCES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Name" hint="How it shows in your list.">
          <Input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} />
        </Field>
        <Field label="Their calendar link" optional hint="Copy it from the listing on their site, in the calendar or iCal settings. Leave it empty if you only want to share your calendar with them.">
          <Input type="url" inputMode="url" value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://" />
        </Field>
        <Field label="Read their calendar">
          <Select value={form.every} onChange={(e) => set({ every: e.target.value })}>
            <option value="5">Every 5 minutes</option>
            <option value="15">Every 15 minutes</option>
            <option value="30">Every 30 minutes</option>
            <option value="60">Every hour</option>
          </Select>
        </Field>
        <details className="rounded-md border border-border">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium">Fees and prices (optional)</summary>
          <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
            <Field label="Their commission (%)" hint="Kept for your records. Nothing is calculated from it yet.">
              <Input type="number" inputMode="decimal" min={0} max={100} step="0.5" value={form.commission} onChange={(e) => set({ commission: e.target.value })} />
            </Field>
            <Field label="Price markup (%)" hint="Only used on the rate parity page.">
              <Input type="number" inputMode="decimal" min={-50} max={100} step="0.5" value={form.markup} onChange={(e) => set({ markup: e.target.value })} />
            </Field>
          </div>
        </details>
      </form>
    </Dialog>
  );
}
