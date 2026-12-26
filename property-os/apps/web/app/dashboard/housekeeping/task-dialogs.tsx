'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { todayYmd } from '../../lib/dates';
import { PRIORITIES, STATUS, TASK_TYPES, type HKTask, type StaffMember } from './types';

const fullName = (s: StaffMember) => `${s.user.first_name} ${s.user.last_name}`;

function StaffSelect({ staff, value, onChange }: { staff: StaffMember[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Assigned to">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nobody yet</option>
        {value && !staff.some((s) => fullName(s) === value) && <option value={value}>{value}</option>}
        {staff.map((s) => <option key={s.id} value={fullName(s)}>{fullName(s)}</option>)}
      </Select>
    </Field>
  );
}

interface NewProps {
  open: boolean;
  propertyId: string;
  staff: StaffMember[] | null;
  onClose: () => void;
  onSaved: () => void;
}

const blankNew = () => ({ task_type: 'custom', title: '', notes: '', due_date: todayYmd(), assigned_to: '', priority: 'normal', estimated_cost: '', vendor: '', vendor_phone: '', blocks_room: false });

export function NewTaskDialog({ open, propertyId, staff, onClose, onSaved }: NewProps) {
  const [form, setForm] = useState(blankNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = { task_type: form.task_type, title: form.title.trim(), due_date: form.due_date, priority: form.priority };
      if (form.notes.trim()) payload.notes = form.notes.trim();
      if (form.assigned_to) payload.assigned_to = form.assigned_to;
      if (form.estimated_cost) payload.estimated_cost = parseFloat(form.estimated_cost);
      if (form.vendor.trim()) payload.vendor = form.vendor.trim();
      if (form.vendor_phone.trim()) payload.vendor_phone = form.vendor_phone.trim();
      if (form.blocks_room) payload.blocks_room = true;
      await api.post(`/properties/${propertyId}/housekeeping`, payload);
      setForm(blankNew());
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The task wasn't saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a task"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="new-task" loading={saving}>Add task</Button>
        </>
      }
    >
      <form id="new-task" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="What needs doing?">
          <Input value={form.title} onChange={(e) => set({ title: e.target.value })} required placeholder="Deep clean room 3" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind of job">
            <Select value={form.task_type} onChange={(e) => set({ task_type: e.target.value })}>
              {TASK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due on">
            <Input type="date" value={form.due_date} onChange={(e) => set({ due_date: e.target.value })} required />
          </Field>
          {staff && <StaffSelect staff={staff} value={form.assigned_to} onChange={(v) => set({ assigned_to: v })} />}
        </div>
        <Field label="Notes" optional>
          <Textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        {form.task_type === 'maintenance' && (
          <div className="space-y-4 border-t border-border pt-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quote (R)" optional>
                <Input type="number" inputMode="decimal" step="0.01" min="0" value={form.estimated_cost} onChange={(e) => set({ estimated_cost: e.target.value })} />
              </Field>
              <Field label="Who is fixing it" optional>
                <Input value={form.vendor} onChange={(e) => set({ vendor: e.target.value })} />
              </Field>
            </div>
            <Field label="Their phone number" optional>
              <Input type="tel" value={form.vendor_phone} onChange={(e) => set({ vendor_phone: e.target.value })} />
            </Field>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="size-5" checked={form.blocks_room} onChange={(e) => set({ blocks_room: e.target.checked })} />
              Take the room off sale until it is fixed
            </label>
          </div>
        )}
      </form>
    </Dialog>
  );
}

interface EditProps {
  task: HKTask | null;
  propertyId: string;
  staff: StaffMember[] | null;
  onClose: () => void;
  onSaved: () => void;
}

export function EditTaskDialog({ task, propertyId, staff, onClose, onSaved }: EditProps) {
  if (!task) return null;
  return <EditForm key={task.id} task={task} propertyId={propertyId} staff={staff} onClose={onClose} onSaved={onSaved} />;
}

function EditForm({ task, propertyId, staff, onClose, onSaved }: EditProps & { task: HKTask }) {
  const [form, setForm] = useState({
    status: task.status,
    priority: task.priority,
    notes: task.notes ?? '',
    assigned_to: task.assigned_to ?? '',
    actual_cost: task.actual_cost != null ? String(task.actual_cost) : '',
    resolution_notes: task.resolution_notes ?? '',
    vendor: task.vendor ?? '',
    vendor_phone: task.vendor_phone ?? '',
    blocks_room: task.blocks_room,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const repair = task.task_type === 'maintenance';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = { status: form.status, priority: form.priority, blocks_room: form.blocks_room, notes: form.notes };
      if (staff) payload.assigned_to = form.assigned_to || null;
      if (repair) {
        if (form.actual_cost) payload.actual_cost = parseFloat(form.actual_cost);
        payload.resolution_notes = form.resolution_notes;
        payload.vendor = form.vendor;
        payload.vendor_phone = form.vendor_phone;
      }
      await api.patch(`/properties/${propertyId}/housekeeping/${task.id}`, payload);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The task wasn't saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={task.room?.name ?? task.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="edit-task" loading={saving}>Save changes</Button>
        </>
      }
    >
      <form id="edit-task" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <p className="text-sm text-muted">{task.title}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select value={form.status} onChange={(e) => set({ status: e.target.value })}>
              {Object.entries(STATUS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </Field>
        </div>
        {staff && <StaffSelect staff={staff} value={form.assigned_to} onChange={(v) => set({ assigned_to: v })} />}
        <Field label="Notes" optional>
          <Textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        {repair && (
          <div className="space-y-4 border-t border-border pt-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Who is fixing it" optional>
                <Input value={form.vendor} onChange={(e) => set({ vendor: e.target.value })} />
              </Field>
              <Field label="Their phone number" optional>
                <Input type="tel" value={form.vendor_phone} onChange={(e) => set({ vendor_phone: e.target.value })} />
              </Field>
            </div>
            <Field
              label="What it cost (R)"
              optional
              hint={task.estimated_cost != null ? `Quoted ${formatCurrency(Number(task.estimated_cost))}.` : undefined}
            >
              <Input type="number" inputMode="decimal" step="0.01" min="0" value={form.actual_cost} onChange={(e) => set({ actual_cost: e.target.value })} />
            </Field>
            <Field label="What was done" optional>
              <Textarea rows={2} value={form.resolution_notes} onChange={(e) => set({ resolution_notes: e.target.value })} />
            </Field>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="size-5" checked={form.blocks_room} onChange={(e) => set({ blocks_room: e.target.checked })} />
              Room is off sale until it is fixed
            </label>
          </div>
        )}
      </form>
    </Dialog>
  );
}
