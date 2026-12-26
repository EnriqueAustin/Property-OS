'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { adminApi, type AdminMetrics } from './lib/admin-api';

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-surface border border-border rounded-xl p-4">
      <p className="text-xs text-muted uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold text-primary mt-1">{value}</p>
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}

export default function AdminOverviewPage() {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi
      .metrics()
      .then(setMetrics)
      .catch((e) => setError(e.message || 'Failed to load metrics'));
  }, []);

  if (error) return <p className="text-danger text-sm">{error}</p>;
  if (!metrics) return <p className="text-muted text-sm">Loading metrics…</p>;

  const zar = (cents: number) =>
    `R${(cents / 100).toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  const maxWeek = Math.max(1, ...metrics.newTenantsPerWeek.map((w) => w.count));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-primary">Platform overview</h1>
        <Link href="/admin/tenants" className="text-sm text-primary underline">
          View all tenants
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card label="MRR" value={zar(metrics.mrrCents)} hint="Active subscriptions" />
        <Card label="Active" value={String(metrics.subscriptionsByStatus.active ?? 0)} hint="Paying tenants" />
        <Card label="Trials ending ≤7d" value={String(metrics.trialsEndingIn7Days)} />
        <Card label="Churn (30d)" value={String(metrics.churnLast30Days)} hint="Cancelled" />
        <Card label="Properties" value={String(metrics.totals.properties)} />
        <Card label="Rooms" value={String(metrics.totals.rooms)} />
        <Card label="Bookings" value={String(metrics.totals.bookings)} />
        <Card
          label="Trialing"
          value={String(metrics.subscriptionsByStatus.trialing ?? 0)}
        />
      </div>

      <div className="bg-surface border border-border rounded-xl p-4">
        <h2 className="text-sm font-semibold text-primary mb-3">New tenants per week (12 weeks)</h2>
        {metrics.newTenantsPerWeek.length === 0 ? (
          <p className="text-muted text-sm">No signups yet.</p>
        ) : (
          <div className="flex items-end gap-2 h-32">
            {metrics.newTenantsPerWeek.map((w) => (
              <div key={w.week} className="flex-1 flex flex-col items-center justify-end gap-1">
                <span className="text-xs text-muted">{w.count}</span>
                <div
                  className="w-full bg-primary/70 rounded-t"
                  style={{ height: `${(w.count / maxWeek) * 100}%`, minHeight: w.count > 0 ? '4px' : '0' }}
                />
                <span className="text-[10px] text-muted">
                  {new Date(w.week).toLocaleDateString('en-ZA', { month: 'short', day: 'numeric' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-surface border border-border rounded-xl p-4">
        <h2 className="text-sm font-semibold text-primary mb-3">Subscriptions by status</h2>
        <div className="flex flex-wrap gap-2">
          {Object.entries(metrics.subscriptionsByStatus).length === 0 ? (
            <p className="text-muted text-sm">No subscription data.</p>
          ) : (
            Object.entries(metrics.subscriptionsByStatus).map(([status, count]) => (
              <span
                key={status}
                className="px-3 py-1 rounded-full bg-primary/10 text-primary text-xs"
              >
                {status}: {count}
              </span>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
