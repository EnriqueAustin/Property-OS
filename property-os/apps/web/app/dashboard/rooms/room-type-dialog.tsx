'use client';

import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { CheckRow } from '../_catalog/check-row';
import { errorText } from '../_catalog/use-load';
import { Photos } from './photos';
import type { RoomType } from './types';

interface Props {
  open: boolean;
  propertyId: string;
  roomType: RoomType | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onPhotosChanged: () => void;
}

const BLANK = { name: '', description: '', price: '', guests: '2', bed: '', size: '', amenities: '', sort: '0', active: true };

function fromRoomType(rt: RoomType) {
  return {
    name: rt.name,
    description: rt.description ?? '',
    price: String(Number(rt.base_price)),
    guests: String(rt.max_occupancy),
    bed: rt.bed_type ?? '',
    size: rt.size_sqm ? String(Number(rt.size_sqm)) : '',
    amenities: rt.amenities.map((a) => a.amenity).join(', '),
    sort: String(rt.sort_order ?? 0),
    active: rt.is_active,
  };
}

export function RoomTypeDialog({ open, propertyId, roomType, onClose, onSaved, onPhotosChanged }: Props) {
  const [form, setForm] = useState(BLANK);
  const [photos, setPhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(roomType ? fromRoomType(roomType) : BLANK);
    setPhotos(roomType?.photos ?? []);
    setError('');
  }, [open, roomType]);

  const set = (patch: Partial<typeof BLANK>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      base_price: Number(form.price),
      max_occupancy: Number(form.guests),
      bed_type: form.bed.trim() || undefined,
      size_sqm: form.size ? Number(form.size) : undefined,
      sort_order: Number(form.sort) || 0,
      is_active: form.active,
      amenities: form.amenities
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
        .map((amenity) => ({ amenity })),
    };
    try {
      if (roomType) await api.patch(`/properties/${propertyId}/room-types/${roomType.id}`, payload);
      else await api.post(`/properties/${propertyId}/room-types`, payload);
      onSaved(roomType ? `${payload.name} saved.` : `${payload.name} added. Now add its rooms.`);
    } catch (err) {
      setError(errorText(err, 'The room type was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={roomType ? `Edit ${roomType.name}` : 'Add a room type'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="room-type-form" loading={saving}>{roomType ? 'Save changes' : 'Add room type'}</Button>
        </>
      }
    >
      <form id="room-type-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <p className="text-sm text-muted">A room type is a group of rooms guests book as one thing, like “Garden double”. It carries the price.</p>
        <Field label="Name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} /></Field>
        <Field label="Description" optional hint="Shown to guests on the booking page.">
          <Textarea value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Price per night (rand)" hint="The standard rate before any seasons or rules.">
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={form.price} onChange={(e) => set({ price: e.target.value })} required />
          </Field>
          <Field label="Most guests">
            <Input type="number" inputMode="numeric" min={1} value={form.guests} onChange={(e) => set({ guests: e.target.value })} required />
          </Field>
          <Field label="Beds" optional><Input value={form.bed} onChange={(e) => set({ bed: e.target.value })} placeholder="Queen, or two singles" /></Field>
          <Field label="Size in square metres" optional>
            <Input type="number" inputMode="decimal" min={0} step="0.1" value={form.size} onChange={(e) => set({ size: e.target.value })} />
          </Field>
        </div>
        <Field label="Amenities" optional hint="Separate with commas.">
          <Input value={form.amenities} onChange={(e) => set({ amenities: e.target.value })} placeholder="Wi-Fi, Aircon, Garden view" />
        </Field>
        <Field label="Position in the list" hint="Lower numbers come first.">
          <Input type="number" inputMode="numeric" value={form.sort} onChange={(e) => set({ sort: e.target.value })} />
        </Field>
        <CheckRow label="Open for booking" hint="Untick to hide this type from guests." checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
        {roomType ? (
          <Photos
            basePath={`/properties/${propertyId}/room-types/${roomType.id}`}
            subject={roomType.name}
            photos={photos}
            onChange={(next) => {
              setPhotos(next);
              onPhotosChanged();
            }}
          />
        ) : (
          <p className="text-sm text-muted">You can add photos once the room type is saved.</p>
        )}
      </form>
    </Dialog>
  );
}
