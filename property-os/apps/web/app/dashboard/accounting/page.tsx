'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, DataList, Dialog, EmptyState, ErrorState, Notice, PageHeader, Panel, SkeletonRows, Status } from '../../components/ui';
import type { Tone } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { useFeatures } from '../../lib/features';
import { formatDateTime } from '../../lib/format';

interface AccountingConnection {
  id: string;
  provider_type: string;
  status: 'pending' | 'active' | 'error' | 'disconnected';
  organisation_name: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}

interface SyncLog {
  id: string;
  entity_type: string;
  direction: string;
  status: 'success' | 'failed';
  error_message: string | null;
  created_at: string;
}

const PROVIDERS = [
  { value: 'xero', label: 'Xero' },
  { value: 'sage', label: 'Sage' },
  { value: 'quickbooks', label: 'QuickBooks' },
  { value: 'zoho', label: 'Zoho Books' },
  { value: 'freshbooks', label: 'FreshBooks' },
];

const STATUS: Record<string, [string, Tone]> = {
  active: ['Connected', 'positive'],
  pending: ['Waiting for you to approve', 'attention'],
  error: ['Needs attention', 'critical'],
  disconnected: ['Disconnected', 'neutral'],
};

const providerLabel = (type: string) => PROVIDERS.find((p) => p.value === type)?.label ?? type;
const entityLabel = (e: string) => e.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function AccountingPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const features = useFeatures();
  const available = PROVIDERS.filter((p) => features?.accounting.includes(p.value));
  const canManage = can('accounting:manage') && available.length > 0;
  const [connections, setConnections] = useState<AccountingConnection[] | null>(null);
  const [logs, setLogs] = useState<SyncLog[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ tone: 'positive' | 'critical'; text: string } | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [provider, setProvider] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<AccountingConnection | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('connected') === 'true') setNotice({ tone: 'positive', text: 'Accounting software connected.' });
    const failed = qs.get('error');
    if (failed) setNotice({ tone: 'critical', text: `The connection failed: ${failed}` });
    if (qs.has('connected') || qs.has('error')) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setError('');
    try {
      const [conns, syncLogs] = await Promise.all([
        api.get<AccountingConnection[]>(`/properties/${propertyId}/accounting/connections`),
        api.get<SyncLog[]>(`/properties/${propertyId}/accounting/sync-logs?limit=20`),
      ]);
      setConnections(Array.isArray(conns) ? conns : []);
      setLogs(Array.isArray(syncLogs) ? syncLogs : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your accounting connections didn't load.");
    }
  }, [propertyId]);

  useEffect(() => { void load(); }, [load]);

  const connect = async () => {
    if (!propertyId || !provider) return;
    setConnecting(true);
    setConnectError('');
    try {
      const res = await api.post<{ authUrl?: string }>(`/properties/${propertyId}/accounting/connections`, { providerType: provider });
      if (res?.authUrl) {
        window.location.href = res.authUrl;
        return;
      }
      setConnectOpen(false);
      await load();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "We couldn't start the connection.");
    } finally {
      setConnecting(false);
    }
  };

  const sync = async (conn: AccountingConnection) => {
    if (!propertyId) return;
    setSyncingId(conn.id);
    setNotice(null);
    try {
      const res = await api.post<{ invoices?: { synced: number; failed: number }; payments?: { synced: number; failed: number } }>(
        `/properties/${propertyId}/accounting/connections/${conn.id}/sync`,
      );
      const failed = (res?.invoices?.failed ?? 0) + (res?.payments?.failed ?? 0);
      setNotice({
        tone: failed > 0 ? 'critical' : 'positive',
        text: `Sent ${res?.invoices?.synced ?? 0} invoices and ${res?.payments?.synced ?? 0} payments to ${providerLabel(conn.provider_type)}${failed > 0 ? `. ${failed} failed, see the activity list below.` : '.'}`,
      });
      await load();
    } catch (err) {
      setNotice({ tone: 'critical', text: err instanceof Error ? err.message : "The sync didn't run." });
    } finally {
      setSyncingId(null);
    }
  };

  const disconnect = async () => {
    if (!propertyId || !disconnecting) return;
    setRemoving(true);
    try {
      await api.delete(`/properties/${propertyId}/accounting/connections/${disconnecting.id}`);
      setDisconnecting(null);
      await load();
    } catch (err) {
      setNotice({ tone: 'critical', text: err instanceof Error ? err.message : "The connection wasn't removed." });
      setDisconnecting(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Accounting"
        description="Send your invoices and payments to your accounting software so your bookkeeper doesn't retype them."
        actions={canManage && <Button onClick={() => { setProvider(''); setConnectError(''); setConnectOpen(true); }}>Connect software</Button>}
      />

      {notice && <Notice tone={notice.tone} action={<Button size="sm" variant="quiet" onClick={() => setNotice(null)}>Dismiss</Button>}>{notice.text}</Notice>}

      <Panel flush title="Connected software">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !connections ? (
          <SkeletonRows rows={2} />
        ) : connections.length === 0 ? (
          <EmptyState title="Nothing connected yet" action={canManage ? <Button onClick={() => setConnectOpen(true)}>Connect software</Button> : undefined}>
            {features && available.length === 0
              ? 'No accounting software can be connected yet. You can download invoices and payments under Data export for your bookkeeper.'
              : 'Connect your accounting software and invoices and payments can be sent across.'}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {connections.map((c) => {
              const [label, tone] = STATUS[c.status] ?? [c.status, 'neutral' as Tone];
              return (
                <li key={c.id} className="px-4 py-4 md:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{providerLabel(c.provider_type)}{c.organisation_name ? `, ${c.organisation_name}` : ''}</p>
                      <p className="text-sm text-muted">{c.last_sync_at ? `Last sent ${formatDateTime(c.last_sync_at)}` : 'Nothing sent yet'}</p>
                    </div>
                    <Status value={c.status} label={label} tone={tone} />
                  </div>
                  {c.last_error && <Notice tone="critical" className="mt-3">{c.last_error}</Notice>}
                  {canManage && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="secondary" loading={syncingId === c.id} onClick={() => sync(c)} icon={<RefreshCw size={16} aria-hidden />}>Send now</Button>
                      <Button variant="quiet" onClick={() => setDisconnecting(c)} aria-label={`Disconnect ${providerLabel(c.provider_type)}`}>Disconnect</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {logs && logs.length > 0 && (
        <Panel flush title="Recent activity" description="The last 20 things sent or received.">
          <DataList
            label="Sync activity"
            rows={logs}
            rowKey={(l) => l.id}
            columns={[
              { key: 't', header: 'When', cell: (l) => formatDateTime(l.created_at) },
              { key: 'e', header: 'What', cell: (l) => entityLabel(l.entity_type) },
              { key: 'd', header: 'Direction', cell: (l) => (l.direction === 'push' || l.direction === 'outbound' ? 'Sent out' : l.direction === 'pull' || l.direction === 'inbound' ? 'Brought in' : l.direction) },
              {
                key: 's',
                header: 'Result',
                cell: (l) => (
                  <>
                    <Status value={l.status} label={l.status === 'success' ? 'Done' : 'Failed'} tone={l.status === 'success' ? 'positive' : 'critical'} />
                    {l.error_message && <span className="mt-1 block text-critical">{l.error_message}</span>}
                  </>
                ),
              },
            ]}
            phone={(l) => ({
              title: entityLabel(l.entity_type),
              aside: <Status value={l.status} label={l.status === 'success' ? 'Done' : 'Failed'} tone={l.status === 'success' ? 'positive' : 'critical'} />,
              detail: (
                <>
                  {formatDateTime(l.created_at)}
                  {l.error_message && <span className="block text-critical">{l.error_message}</span>}
                </>
              ),
            })}
            empty={{ title: 'No activity yet' }}
          />
        </Panel>
      )}

      <Dialog
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        title="Connect accounting software"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConnectOpen(false)}>Cancel</Button>
            <Button onClick={connect} loading={connecting} disabled={!provider}>Continue to sign in</Button>
          </>
        }
      >
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm text-muted">You will sign in with your accounting software and allow access. Nothing is sent until you choose.</legend>
          {PROVIDERS.map((p) => (
            <label key={p.value} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-sm font-medium ${provider === p.value ? 'border-primary bg-primary-soft' : 'border-control'}`}>
              <input type="radio" name="provider" className="size-4" checked={provider === p.value} onChange={() => setProvider(p.value)} />
              {p.label}
            </label>
          ))}
        </fieldset>
        {connectError && <Notice tone="critical" className="mt-4">{connectError}</Notice>}
      </Dialog>

      <Dialog
        open={!!disconnecting}
        onClose={() => setDisconnecting(null)}
        title={disconnecting ? `Disconnect ${providerLabel(disconnecting.provider_type)}?` : 'Disconnect'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisconnecting(null)}>Keep it connected</Button>
            <Button variant="danger" loading={removing} onClick={disconnect}>Disconnect</Button>
          </>
        }
      >
        <p className="text-sm">
          Nothing more will be sent to {disconnecting ? providerLabel(disconnecting.provider_type) : 'it'}. What was already sent stays there.
        </p>
      </Dialog>
    </div>
  );
}
