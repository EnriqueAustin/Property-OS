'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Button, DataList, Dialog, ErrorState, Field, Notice, PageHeader, Panel, Skeleton, Status, Textarea } from '../../../components/ui';
import { formatCurrency, formatDate, formatDateTime } from '../../../lib/format';
import { errorText } from '../../../dashboard/_catalog/use-load';
import { adminApi, type TenantDetail } from '../../lib/admin-api';
import { startImpersonation } from '../../lib/impersonation';

type Action = 'suspend' | 'unsuspend' | 'impersonate';

const COPY: Record<Action, { title: string; confirm: string; warn: string }> = {
  suspend: { title: 'Suspend this customer?', confirm: 'Suspend', warn: 'They and their staff are locked out until you unsuspend them.' },
  unsuspend: { title: 'Unsuspend this customer?', confirm: 'Unsuspend', warn: 'They and their staff can sign in again.' },
  impersonate: { title: 'Sign in as this customer?', confirm: 'Sign in as them', warn: 'You will see their account as they do. Everything you do is logged against your name.' },
};

export default function TenantDetailPage() {
  const params = useParams();
  const userId = (Array.isArray(params.userId) ? params.userId[0] : params.userId) ?? '';
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [error, setError] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    try {
      setTenant(await adminApi.tenant(userId));
      setError('');
    } catch (e) {
      setError(errorText(e, 'This customer did not load.'));
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async () => {
    if (!action) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'impersonate') {
        const res = await adminApi.impersonate(userId, reason.trim());
        startImpersonation(res.accessToken, res.impersonating.email);
        return;
      }
      await (action === 'suspend' ? adminApi.suspend : adminApi.unsuspend)(userId, reason.trim());
      setDone(action === 'suspend' ? 'Customer suspended.' : 'Customer unsuspended.');
      setAction(null);
      setReason('');
      await load();
    } catch (e) {
      setError(errorText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (!tenant) {
    return error ? (
      <Panel><ErrorState message={error} onRetry={() => void load()} /></Panel>
    ) : (
      <div className="space-y-4" role="status" aria-label="Loading"><Skeleton className="h-8 w-64" /><Skeleton className="h-40 w-full" /></div>
    );
  }

  const suspended = !!tenant.suspendedAt;
  const sub = tenant.subscription;
  return (
    <div className="space-y-6">
      <Link href="/admin/tenants" className="inline-flex min-h-11 items-center text-sm text-primary hover:underline">All customers</Link>
      <PageHeader
        title={`${tenant.firstName} ${tenant.lastName}`}
        description={[tenant.email, tenant.phone].filter(Boolean).join(' · ')}
        actions={
          <>
            <Button variant="secondary" disabled={tenant.platformRole === 'super_admin'} onClick={() => { setError(''); setAction('impersonate'); }}>Sign in as them</Button>
            {suspended ? (
              <Button onClick={() => { setError(''); setAction('unsuspend'); }}>Unsuspend</Button>
            ) : (
              <Button variant="danger" onClick={() => { setError(''); setAction('suspend'); }}>Suspend</Button>
            )}
          </>
        }
      />
      {suspended && <Notice tone="critical">Suspended on {formatDateTime(tenant.suspendedAt!)}.</Notice>}
      {done && <Notice tone="positive">{done}</Notice>}

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Account">
          <dl className="divide-y divide-border text-sm">
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">Joined</dt><dd>{formatDate(tenant.createdAt.slice(0, 10))}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-muted">Last signed in</dt><dd>{tenant.lastLoginAt ? formatDateTime(tenant.lastLoginAt) : 'Never'}</dd></div>
          </dl>
        </Panel>
        <Panel title="Subscription">
          {sub ? (
            <dl className="divide-y divide-border text-sm">
              <div className="flex justify-between gap-4 py-2"><dt className="text-muted">Plan</dt><dd>{sub.plan}</dd></div>
              <div className="flex justify-between gap-4 py-2"><dt className="text-muted">Status</dt><dd><Status value={sub.status} label={sub.status.replace('_', ' ')} tone="neutral" /></dd></div>
              <div className="flex justify-between gap-4 py-2"><dt className="text-muted">Price</dt><dd className="tabular">{formatCurrency(sub.amountCents / 100)} a month</dd></div>
            </dl>
          ) : (
            <p className="text-sm text-muted">No subscription.</p>
          )}
        </Panel>
      </div>

      <Panel title={`Properties (${tenant.properties.length})`} flush>
        <DataList
          label="Properties"
          rows={tenant.properties}
          rowKey={(p) => p.id}
          columns={[
            { key: 'name', header: 'Name', cell: (p) => p.name },
            { key: 'city', header: 'City', cell: (p) => p.city ?? '–' },
            { key: 'rooms', header: 'Rooms', align: 'right', cell: (p) => p.roomsCount },
            { key: 'bookings', header: 'Bookings', align: 'right', cell: (p) => p.bookingsCount },
            { key: 'active', header: 'State', cell: (p) => <Status value={p.isActive ? 'on' : 'off'} label={p.isActive ? 'Active' : 'Switched off'} tone={p.isActive ? 'positive' : 'neutral'} /> },
          ]}
          phone={(p) => ({
            title: p.name,
            aside: <Status value={p.isActive ? 'on' : 'off'} label={p.isActive ? 'Active' : 'Switched off'} tone={p.isActive ? 'positive' : 'neutral'} />,
            detail: `${p.city ?? 'No city'} · ${p.roomsCount} rooms · ${p.bookingsCount} bookings`,
          })}
          empty={{ title: 'No properties yet' }}
        />
      </Panel>

      <Dialog
        open={!!action}
        onClose={() => setAction(null)}
        title={action ? COPY[action].title : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>Cancel</Button>
            <Button variant={action === 'suspend' ? 'danger' : 'primary'} loading={busy} disabled={!reason.trim()} onClick={run}>{action ? COPY[action].confirm : ''}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm">{action ? COPY[action].warn : ''}</p>
          <Field label="Reason" hint="Saved in the audit log.">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && <p role="alert" className="text-sm text-critical">{error}</p>}
        </div>
      </Dialog>
    </div>
  );
}
