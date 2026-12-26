'use client';

import { useCallback, useEffect, useState } from 'react';
import { ErrorState, PageHeader, LinkButton, Panel, Skeleton, Status } from '../components/ui';
import { formatCurrency, formatDate } from '../lib/format';
import { errorText } from '../dashboard/_catalog/use-load';
import { adminApi, type AdminMetrics } from './lib/admin-api';

const STATUS_LABELS: Record<string, string> = {
  active: 'Paying',
  trialing: 'On a free trial',
  past_due: 'Payment failed',
  cancelled: 'Cancelled',
  suspended: 'Suspended',
};

function Row({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt>
        {label}
        {note && <span className="block text-sm text-muted">{note}</span>}
      </dt>
      <dd className="tabular font-medium">{value}</dd>
    </div>
  );
}

export default function AdminOverviewPage() {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    adminApi.metrics().then(setMetrics).catch((e) => setError(errorText(e, 'The numbers did not load.')));
  }, []);

  useEffect(load, [load]);

  const weeks = metrics?.newTenantsPerWeek ?? [];
  const maxWeek = Math.max(1, ...weeks.map((w) => w.count));

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" description="How the platform is doing right now." actions={<LinkButton variant="secondary" href="/admin/tenants">All customers</LinkButton>} />
      {error ? (
        <Panel><ErrorState message={error} onRetry={load} /></Panel>
      ) : !metrics ? (
        <div className="space-y-4" role="status" aria-label="Loading">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            <Panel title="Money and customers" description="Monthly recurring revenue is what active subscriptions pay each month.">
              <dl className="divide-y divide-border">
                <Row label="Monthly recurring revenue" value={formatCurrency(metrics.mrrCents / 100)} note="Active subscriptions only" />
                <Row label="Paying customers" value={metrics.subscriptionsByStatus.active ?? 0} />
                <Row label="On a free trial" value={metrics.subscriptionsByStatus.trialing ?? 0} />
                <Row label="Trials ending in the next 7 days" value={metrics.trialsEndingIn7Days} />
                <Row label="Cancelled in the last 30 days" value={metrics.churnLast30Days} />
              </dl>
            </Panel>
            <Panel title="Everything customers have set up" description="Across all customers, all time.">
              <dl className="divide-y divide-border">
                <Row label="Properties" value={metrics.totals.properties} />
                <Row label="Rooms" value={metrics.totals.rooms} />
                <Row label="Bookings" value={metrics.totals.bookings} />
              </dl>
              {Object.keys(metrics.subscriptionsByStatus).length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  {Object.entries(metrics.subscriptionsByStatus).map(([status, count]) => (
                    <Status key={status} value={status} label={`${STATUS_LABELS[status] ?? status}: ${count}`} tone="neutral" />
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <Panel title="New customers each week" description="The last 12 weeks.">
            {weeks.length === 0 ? (
              <p className="text-sm text-muted">Nobody has signed up yet.</p>
            ) : (
              <ol className="flex h-36 items-end gap-1.5">
                {weeks.map((w) => (
                  <li key={w.week} className="flex h-full min-w-0 max-w-16 flex-1 flex-col items-center justify-end gap-1" aria-label={`Week of ${w.week.slice(0, 10)}: ${w.count} new`}>
                    <span className="tabular text-xs text-muted">{w.count}</span>
                    <div className="w-full rounded-t bg-primary" style={{ height: `${(w.count / maxWeek) * 100}%`, minHeight: w.count > 0 ? 4 : 0 }} />
                    <span className="max-w-full truncate text-xs text-muted">{formatDate(w.week.slice(0, 10))}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
