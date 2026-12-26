'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button, Field, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { API_BASE } from '../rooms/types';
import type { Channel } from './types';

function CopyField({ label, hint, value }: { label: string; hint?: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div className="flex items-end gap-2">
      <Field label={label} hint={failed ? 'Copying is blocked here. Press and hold the link to select it.' : hint} className="flex-1">
        <Input readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      </Field>
      <Button variant="secondary" onClick={copy} icon={copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} className="mb-0.5">
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

interface Props {
  propertyId: string;
  channel: Channel;
  canManage: boolean;
}

export function CalendarLinks({ propertyId, channel, canManage }: Props) {
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setToken(null);
    setFailed(false);
    if (!canManage) return;
    let cancelled = false;
    api
      .get<{ token: string | null }>(`/properties/${propertyId}/channels/${channel.id}/ical-export-token`)
      .then((r) => !cancelled && setToken(r?.token ?? null))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [propertyId, channel.id, canManage]);

  return (
    <div className="space-y-4">
      {channel.ical_import_url ? (
        <CopyField label="Their calendar, which we read" hint="This is the link you gave us." value={channel.ical_import_url} />
      ) : (
        <p className="text-sm text-muted">No link from them yet, so nothing is read in. Their bookings will not appear here.</p>
      )}
      <div>
        <h4 className="mb-1 text-sm font-medium">Your calendar, for them to read</h4>
        {!canManage ? (
          <p className="text-sm text-muted">Only people who manage channels can see these links.</p>
        ) : failed ? (
          <p className="text-sm text-critical">The links did not load. Close this and open it again.</p>
        ) : channel.mappings.length === 0 ? (
          <p className="text-sm text-muted">Link a room type first. You get one calendar link for each.</p>
        ) : !token ? (
          <p className="text-sm text-muted">Loading links…</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted">Paste each link into the calendar import on their site. Keep them private: anyone with a link can see when that room type is taken.</p>
            {channel.mappings.map((m) => (
              <CopyField key={m.id} label={m.room_type?.name ?? 'Room type'} value={`${API_BASE}/public/ical/${token}/${m.room_type_id}`} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
