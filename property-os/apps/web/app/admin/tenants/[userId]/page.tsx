'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { adminApi, type TenantDetail } from '../../lib/admin-api';
import { startImpersonation } from '../../lib/impersonation';

export default function TenantDetailPage() {
  const params = useParams();
  const userId = (Array.isArray(params.userId) ? params.userId[0] : params.userId) ?? '';
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      setTenant(await adminApi.tenant(userId));
    } catch (e: any) {
      setError(e.message || 'Failed to load tenant');
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  const askReason = (action: string): string | null => {
    const reason = window.prompt(`Reason for ${action} (recorded in the audit log):`);
    if (reason === null) return null;
    if (!reason.trim()) {
      setError('A reason is required.');
      return null;
    }
    return reason.trim();
  };

  const onSuspend = async () => {
    const reason = askReason('suspending this tenant');
    if (!reason) return;
    setBusy(true);
    setError('');
    try {
      await adminApi.suspend(userId, reason);
      setNotice('Tenant suspended.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Suspend failed');
    }
    setBusy(false);
  };

  const onUnsuspend = async () => {
    const reason = askReason('unsuspending this tenant');
    if (!reason) return;
    setBusy(true);
    setError('');
    try {
      await adminApi.unsuspend(userId, reason);
      setNotice('Tenant unsuspended.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Unsuspend failed');
    }
    setBusy(false);
  };

  const onImpersonate = async () => {
    const reason = askReason('impersonating this tenant');
    if (!reason) return;
    setBusy(true);
    setError('');
    try {
      const res = await adminApi.impersonate(userId, reason);
      startImpersonation(res.accessToken, res.impersonating.email);
    } catch (e: any) {
      setError(e.message || 'Impersonation failed');
      setBusy(false);
    }
  };

  if (error && !tenant) return <p className="text-danger text-sm">{error}</p>;
  if (!tenant) return <p className="text-muted text-sm">Loading…</p>;

  const suspended = !!tenant.suspendedAt;

  return (
    <div className="space-y-6">
      <Link href="/admin/tenants" className="text-sm text-muted hover:text-primary">
        ← Back to tenants
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold text-primary">
            {tenant.firstName} {tenant.lastName}
          </h1>
          <p className="text-muted text-sm">{tenant.email}</p>
          {tenant.phone && <p className="text-muted text-sm">{tenant.phone}</p>}
          {suspended && (
            <span className="inline-block mt-2 px-2 py-0.5 rounded bg-danger/10 text-danger text-xs">
              Suspended {new Date(tenant.suspendedAt!).toLocaleString('en-ZA')}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {suspended ? (
            <button
              onClick={onUnsuspend}
              disabled={busy}
              className="px-3 py-2 rounded-lg bg-primary text-white text-sm disabled:opacity-50"
            >
              Unsuspend
            </button>
          ) : (
            <button
              onClick={onSuspend}
              disabled={busy}
              className="px-3 py-2 rounded-lg bg-danger text-white text-sm disabled:opacity-50"
            >
              Suspend
            </button>
          )}
          <button
            onClick={onImpersonate}
            disabled={busy || tenant.platformRole === 'super_admin'}
            className="px-3 py-2 rounded-lg border border-border text-sm disabled:opacity-50"
          >
            Impersonate
          </button>
        </div>
      </div>

      {notice && <p className="text-primary text-sm">{notice}</p>}
      {error && <p className="text-danger text-sm">{error}</p>}

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="bg-surface border border-border rounded-xl p-4">
          <h2 className="text-sm font-semibold text-primary mb-2">Account</h2>
          <dl className="text-sm space-y-1">
            <div className="flex justify-between">
              <dt className="text-muted">Joined</dt>
              <dd>{new Date(tenant.createdAt).toLocaleDateString('en-ZA')}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Last login</dt>
              <dd>
                {tenant.lastLoginAt
                  ? new Date(tenant.lastLoginAt).toLocaleString('en-ZA')
                  : 'Never'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="bg-surface border border-border rounded-xl p-4">
          <h2 className="text-sm font-semibold text-primary mb-2">Subscription</h2>
          {tenant.subscription ? (
            <dl className="text-sm space-y-1">
              <div className="flex justify-between">
                <dt className="text-muted">Plan</dt>
                <dd>{tenant.subscription.plan}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Status</dt>
                <dd>{tenant.subscription.status}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Amount</dt>
                <dd>R{(tenant.subscription.amountCents / 100).toFixed(0)}/mo</dd>
              </div>
            </dl>
          ) : (
            <p className="text-muted text-sm">No subscription.</p>
          )}
        </div>
      </div>

      <div className="bg-surface border border-border rounded-xl p-4">
        <h2 className="text-sm font-semibold text-primary mb-3">
          Properties ({tenant.properties.length})
        </h2>
        {tenant.properties.length === 0 ? (
          <p className="text-muted text-sm">No properties.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-muted">
              <tr>
                <th className="text-left py-1 font-medium">Name</th>
                <th className="text-left py-1 font-medium">City</th>
                <th className="text-left py-1 font-medium">Rooms</th>
                <th className="text-left py-1 font-medium">Bookings</th>
                <th className="text-left py-1 font-medium">Active</th>
              </tr>
            </thead>
            <tbody>
              {tenant.properties.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="py-1">{p.name}</td>
                  <td className="py-1">{p.city ?? '—'}</td>
                  <td className="py-1">{p.roomsCount}</td>
                  <td className="py-1">{p.bookingsCount}</td>
                  <td className="py-1">{p.isActive ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
