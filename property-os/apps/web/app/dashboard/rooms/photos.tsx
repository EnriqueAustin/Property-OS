'use client';

import { useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { Notice } from '../../components/ui';
import { api } from '../../lib/api';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { errorText } from '../_catalog/use-load';
import { API_BASE, photoUrl } from './types';

interface PhotosProps {
  /** e.g. `/properties/<id>/rooms/<roomId>` */
  basePath: string;
  photos: string[];
  subject: string;
  onChange: (photos: string[]) => void;
}

export function Photos({ basePath, photos, subject, onChange }: PhotosProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);

  const upload = async (files: FileList) => {
    setUploading(true);
    setError('');
    try {
      const body = new FormData();
      Array.from(files).forEach((f) => body.append('files', f));
      const res = await fetch(`${API_BASE}${basePath}/photos`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'propertyos' },
        body,
      });
      if (!res.ok) throw new Error('The photos did not upload. Use JPG, PNG or WebP files and try again.');
      const json = await res.json();
      onChange(json.data?.photos ?? json.photos ?? []);
    } catch (err) {
      setError(errorText(err, 'The photos did not upload.'));
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      await api.delete(`${basePath}/photos/${removing}`);
      onChange(photos.filter((p) => p !== removing));
      setRemoving(null);
    } catch (err) {
      setError(errorText(err, 'The photo was not removed.'));
      setRemoving(null);
    }
  };

  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">Photos</p>
      <p className="mb-3 text-sm text-muted">Guests see these on the booking page. The first photo is the main one.</p>
      {error && <Notice tone="critical" className="mb-3">{error}</Notice>}
      <ul className="flex flex-wrap gap-3">
        {photos.map((photo, i) => (
          <li key={photo} className="relative size-24 overflow-hidden rounded-md border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl(photo)} alt={`${subject}, photo ${i + 1}`} className="size-full object-cover" />
            <button
              type="button"
              onClick={() => setRemoving(photo)}
              aria-label={`Remove photo ${i + 1}`}
              className="absolute right-1 top-1 grid size-9 place-items-center rounded-md bg-surface text-critical shadow"
            >
              <Trash2 size={16} aria-hidden />
            </button>
          </li>
        ))}
        <li>
          <label className="grid size-24 cursor-pointer place-items-center rounded-md border border-dashed border-control text-center text-sm text-muted hover:bg-sunken focus-within:outline-2">
            <span className="flex flex-col items-center gap-1">
              <Upload size={18} aria-hidden />
              {uploading ? 'Uploading' : 'Add photos'}
            </span>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                if (e.target.files?.length) void upload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </li>
      </ul>
      <ConfirmDialog open={!!removing} title="Remove this photo?" confirmLabel="Remove photo" onConfirm={remove} onClose={() => setRemoving(null)}>
        It will no longer show on your booking page.
      </ConfirmDialog>
    </div>
  );
}
