'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState, Panel, Skeleton } from '../../components/ui';
import { GuestShell } from '../../components/guest/guest-shell';
import { Rows } from '../../components/guest/rows';
import { GuestApiError, errorMessage, guestRequest, readGuestToken } from '../../components/guest/guest-api';
import { formatTime } from '../../lib/format';

interface Guestbook {
  propertyName: string;
  wifiName: string | null;
  wifiPassword: string | null;
  wifiPasswordHidden?: boolean;
  houseRules: string | null;
  localTips: string | null;
  emergencyContact: string | null;
  checkInTime: string;
  checkOutTime: string;
  address: string;
  phone: string | null;
}

export default function GuestbookPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<Guestbook | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<GuestApiError | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    // The Wi-Fi password only comes back for a guest holding a booking session.
    guestRequest<Guestbook>(`/public/properties/${slug}/guestbook`, { token: readGuestToken() })
      .then(setData)
      .catch((err) => setError(err instanceof GuestApiError ? err : new GuestApiError(errorMessage(err), 0)))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(load, [load]);

  if (loading) {
    return (
      <GuestShell fallbackTitle="Guest book">
        <div className="space-y-3" role="status" aria-label="Loading">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </GuestShell>
    );
  }

  if (error || !data) {
    const missing = error?.status === 404;
    return (
      <GuestShell fallbackTitle="Guest book">
        <Panel>
          <ErrorState
            title={missing ? 'We could not find this guest book' : "The guest book didn't load"}
            message={missing ? 'The link may be wrong.' : error?.message}
            onRetry={missing ? undefined : load}
          />
        </Panel>
      </GuestShell>
    );
  }

  const text = 'whitespace-pre-line text-sm leading-relaxed';
  return (
    <GuestShell property={{ name: data.propertyName, location: data.address || null }}>
      <div className="space-y-4">
        <p className="text-sm text-muted">Everything you need for your stay.</p>

        {(data.wifiName || data.wifiPassword || data.wifiPasswordHidden) && (
          <Panel title="Wi-Fi">
            <Rows
              rows={[
                ...(data.wifiName ? [{ label: 'Network', value: <span className="font-semibold">{data.wifiName}</span> }] : []),
                ...(data.wifiPassword ? [{ label: 'Password', value: <span className="font-semibold">{data.wifiPassword}</span> }] : []),
              ]}
            />
            {!data.wifiPassword && data.wifiPasswordHidden && (
              <p className="mt-2 text-sm text-muted">The Wi-Fi password is shown to guests who open this page from their booking link.</p>
            )}
          </Panel>
        )}

        <Panel title="Times">
          <Rows
            rows={[
              { label: 'Check-in', value: <span className="tabular">{formatTime(data.checkInTime)}</span> },
              { label: 'Check-out', value: <span className="tabular">{formatTime(data.checkOutTime)}</span> },
            ]}
          />
        </Panel>

        {data.houseRules && (
          <Panel title="House rules">
            <p className={text}>{data.houseRules}</p>
          </Panel>
        )}

        {data.localTips && (
          <Panel title="Local tips">
            <p className={text}>{data.localTips}</p>
          </Panel>
        )}

        {(data.emergencyContact || data.phone) && (
          <Panel title="Contact">
            <Rows
              rows={[
                ...(data.phone ? [{ label: 'Reception', value: <a href={`tel:${data.phone.replace(/\s/g, '')}`} className="font-semibold text-primary underline">{data.phone}</a> }] : []),
                ...(data.emergencyContact ? [{ label: 'Emergency', value: <span className="font-semibold">{data.emergencyContact}</span> }] : []),
                ...(data.address ? [{ label: 'Address', value: data.address }] : []),
              ]}
            />
          </Panel>
        )}
      </div>
    </GuestShell>
  );
}
