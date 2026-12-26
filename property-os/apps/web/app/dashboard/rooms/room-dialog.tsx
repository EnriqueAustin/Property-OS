'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { errorText } from '../_catalog/use-load';
import { Photos } from './photos';
import type { Room, RoomType } from './types';

interface Props {
  open: boolean;
  propertyId: string;
  roomTypes: RoomType[];
  room: Room | null;
  /** Pre-selects the type when adding from a type's own list. */
  defaultTypeId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onPhotosChanged: () => void;
}

const BLANK = { typeId: '', name: '', floor: '', notes: '', sort: '0', active: true };

export function RoomDialog({ open, propertyId, roomTypes, room, defaultTypeId, onClose, onSaved, onPhotosChanged }: Props) {
  const [form, setForm] = useState(BLANK);
  const [photos, setPhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(
      room
        ? { typeId: room.room_type_id, name: room.name, floor: room.floor ?? '', notes: room.notes ?? '', sort: String(room.sort_order ?? 0), active: room.is_active }
        : { ...BLANK, typeId: defaultTypeId ?? roomTypes[0]?.id ?? '' },
    );
    setPhotos(room?.photos ?? []);
    setError('');
  }, [open, room, defaultTypeId, roomTypes]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      room_type_id: form.typeId,
      name: form.name.trim(),
      floor: form.floor.trim() || undefined,
      notes: form.notes.trim() || undefined,
      sort_order: Number(form.sort) || 0,
      is_active: form.active,
    };
    try {
      if (room) await api.patch(`/properties/${propertyId}/rooms/${room.id}`, payload);
      else await api.post(`/properties/${propertyId}/rooms`, payload);
      onSaved(room ? `${payload.name} saved.` : `${payload.name} added. It is open for booking for the next 365 days.`);
    } catch (err) {
      setError(errorText(err, 'The room was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={room ? `Edit ${room.name}` : 'Add a room'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="room-form" loading={saving}>{room ? 'Save changes' : 'Add room'}</Button>
        </>
      }
    >
      <form id="room-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Room name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required placeholder="Room 1" /></Field>
        <Field label="Room type" hint="The type sets the price and what guests read.">
          <Select value={form.typeId} onChange={(e) => set({ typeId: e.target.value })} required>
            <option value="" disabled>Choose a room type</option>
            {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Floor" optional><Input value={form.floor} onChange={(e) => set({ floor: e.target.value })} placeholder="Ground" /></Field>
          <Field label="Position in the list" hint="Lower numbers come first.">
            <Input type="number" inputMode="numeric" value={form.sort} onChange={(e) => set({ sort: e.target.value })} />
          </Field>
        </div>
        <Field label="Notes for staff" optional hint="Guests never see these.">
          <Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <CheckRow label="In use" hint="Untick to take this room out of sale, for example while it is being renovated." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
        {room ? (
          <Photos
            basePath={`/properties/${propertyId}/rooms/${room.id}`}
            subject={room.name}
            photos={photos}
            onChange={(next) => {
              setPhotos(next);
              onPhotosChanged();
            }}
          />
        ) : null}
      </form>
    </Dialog>
  );
}
