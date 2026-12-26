'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';
import { Button, LinkButton, Notice } from '../components/ui';
import { useAuth } from '../lib/auth-context';

function CopyRow({ label, text, multiline }: { label: string; text: string; multiline?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2500);
  };

  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        {multiline ? (
          <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-border bg-sunken p-3 text-xs">{text}</pre>
        ) : (
          <input readOnly value={text} aria-label={label} onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-md border border-control bg-surface px-3 text-base md:text-sm" />
        )}
        <Button variant="secondary" onClick={copy} icon={state === 'copied' ? <Check size={16} /> : <Copy size={16} />}>
          {state === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {state === 'failed' && <p role="alert" className="mt-1.5 text-sm text-critical">Your browser blocked copying. Select the text and copy it yourself.</p>}
    </div>
  );
}

interface DoneProps {
  propertyName: string;
  slug: string;
  published: boolean;
  hasPayment: boolean;
  roomTypes: number;
  rooms: number;
  onFinish: () => void;
}

export default function Done({ propertyName, slug, published, hasPayment, roomTypes, rooms, onFinish }: DoneProps) {
  const { refreshProperties, selectProperty } = useAuth();
  const router = useRouter();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const bookingUrl = `${origin}/book/${slug}`;
  const embed = `<iframe src="${bookingUrl}" title="Book ${propertyName}" style="width:100%;height:720px;border:0"></iframe>`;

  const openImport = async () => {
    const property = (await refreshProperties()).find((p) => p.slug === slug);
    if (property) selectProperty(property);
    router.push('/dashboard/bookings/import');
  };

  return (
    <div className="space-y-6">
      {published ? (
        <Notice tone="positive">
          {propertyName} is open for bookings: {roomTypes} room type{roomTypes === 1 ? '' : 's'}, {rooms} room{rooms === 1 ? '' : 's'}.
        </Notice>
      ) : (
        <Notice tone="attention">Your booking page is not published yet. Publish it from Settings when you are ready.</Notice>
      )}
      {!hasPayment && (
        <Notice tone="attention">
          No payment method is switched on, so guests cannot pay online yet. You can still take bookings and record payments yourself.
        </Notice>
      )}

      <Notice tone="info" action={<Button size="sm" variant="secondary" onClick={openImport}>Import bookings</Button>}>
        Do you already have bookings? Import them before you share your link, so no room is booked twice.
      </Notice>

      <CopyRow label="Your booking link" text={bookingUrl} />
      <CopyRow label="To show it on your own website, paste this where you want it" text={embed} multiline />

      <div className="flex flex-col gap-2 border-t border-border pt-6 sm:flex-row">
        <Button onClick={onFinish}>Go to your dashboard</Button>
        <LinkButton href={bookingUrl} target="_blank" rel="noreferrer" variant="secondary">See the page guests see</LinkButton>
      </div>
      <p className="text-sm text-muted">
        Add photos, descriptions and more rooms under Settings and Rooms &amp; rates.
      </p>
    </div>
  );
}
