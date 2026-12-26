'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataList, Dialog, Field, Money, Notice, PageHeader, Panel, Select, Status, Textarea } from '../../components/ui';
import type { Tone } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';

interface Refund {
  id: string;
  amount: number;
  currency: string;
  status: string;
  reason: string;
  reason_details: string | null;
  created_at: string;
  updated_at?: string;
  requested_by?: string | null;
  booking: { reference_number: string } | null;
  original_payment: { amount: number; provider: string } | null;
}

interface Meta {
  page: number;
  totalPages: number;
  total: number;
}

interface Capability {
  payfastApiEnabled: boolean;
  canApproveOwn: boolean;
  message: string;
}

type Action = 'approve' | 'reject' | 'process' | 'settle';

const STATUS: Record<string, [string, Tone]> = {
  requested: ['Needs approval', 'attention'],
  approved: ['Approved, not paid out', 'info'],
  processing: ['Check with PayFast', 'attention'],
  completed: ['Paid back', 'positive'],
  rejected: ['Rejected', 'neutral'],
  failed: ['Failed', 'critical'],
};

const PROVIDER: Record<string, string> = { payfast: 'PayFast', eft: 'EFT', cash: 'cash', card_manual: 'card machine' };

const reasonLabel = (r: string) => {
  const text = r.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export default function RefundsPage() {
  const { property, user, can } = useAuth();
  const propertyId = property?.id;
  const canManage = can('payments:manage');
  const [refunds, setRefunds] = useState<Refund[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ page: 1, totalPages: 1, total: 0 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [capability, setCapability] = useState<Capability | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState<{ action: 'reject' | 'process' | 'settle'; refund: Refund; paid?: boolean } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [dialogError, setDialogError] = useState('');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setRefunds(null);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    try {
      const res = await api.get<{ data: Refund[]; meta: Meta }>(`/properties/${propertyId}/refunds?${params}`);
      setRefunds(res.data ?? []);
      setMeta(res.meta ?? { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refunds didn't load.");
    }
  }, [propertyId, page, status]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!propertyId) return;
    api
      .get<Capability>(`/properties/${propertyId}/refunds/capability`)
      .then(setCapability)
      .catch(() => setCapability(null));
  }, [propertyId]);

  const run = async (action: Action, refund: Refund, body: object = {}) => {
    if (!propertyId) return false;
    setBusyId(refund.id);
    setActionError('');
    try {
      await api.patch(`/properties/${propertyId}/refunds/${refund.id}/${action}`, body);
      await load();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'That did not work.';
      if (pending) setDialogError(message);
      else setActionError(message);
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const closeDialog = () => {
    setPending(null);
    setRejectReason('');
    setDialogError('');
  };

  const confirm = async () => {
    if (!pending) return;
    if (pending.action === 'reject' && !rejectReason.trim()) {
      setDialogError('Say why, so the guest can be told.');
      return;
    }
    const body = pending.action === 'reject' ? { reason: rejectReason.trim() } : pending.action === 'settle' ? { paid: pending.paid } : {};
    const done = await run(pending.action, pending.refund, body);
    if (done) closeDialog();
  };

  const own = (r: Refund) => !!user && r.requested_by === user.id && !capability?.canApproveOwn;
  const automatic = (r: Refund) => !!capability?.payfastApiEnabled && r.original_payment?.provider === 'payfast';

  const actions = (r: Refund) => {
    if (!canManage) return null;
    if (r.status === 'requested') {
      return (
        <span className="flex flex-wrap gap-2">
          <Button
            size="sm"
            loading={busyId === r.id}
            disabled={own(r)}
            title={own(r) ? 'Another staff member must approve a refund you requested' : undefined}
            onClick={() => run('approve', r)}
          >
            Approve
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPending({ action: 'reject', refund: r })}>Reject</Button>
        </span>
      );
    }
    if (r.status === 'approved') {
      return <Button size="sm" onClick={() => setPending({ action: 'process', refund: r })}>{automatic(r) ? 'Pay out' : 'Record as paid'}</Button>;
    }
    if (r.status === 'processing') {
      return (
        <span className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setPending({ action: 'settle', refund: r, paid: true })}>It was paid</Button>
          <Button size="sm" variant="secondary" onClick={() => setPending({ action: 'settle', refund: r, paid: false })}>It was not paid</Button>
        </span>
      );
    }
    return null;
  };

  const dialog = pending && dialogText(pending.action, pending.paid, automatic(pending.refund));

  const who = (r: Refund) => r.booking?.reference_number ?? 'this booking';

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Refunds" description={capability?.canApproveOwn ? 'Money going back to guests. You are the only person who can approve refunds here.' : 'Money going back to guests. The person who asks for a refund cannot approve it.'} />

      {capability && (
        <Notice tone={capability.payfastApiEnabled ? 'positive' : 'attention'}>
          <span className="font-medium">{capability.payfastApiEnabled ? 'PayFast pays card refunds back automatically. ' : 'You pay refunds back by hand. '}</span>
          {capability.message}
        </Notice>
      )}
      {actionError && <Notice tone="critical">{actionError}</Notice>}

      <Panel
        flush
        title="Refund requests"
        description={status ? `Showing ${STATUS[status]?.[0].toLowerCase() ?? status}, newest first.` : 'Newest first.'}
        actions={
          <Field label="Show" className="w-48">
            <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All refunds</option>
              <option value="requested">Needs approval</option>
              <option value="approved">Approved, not paid out</option>
              <option value="processing">Check with PayFast</option>
              <option value="completed">Paid back</option>
              <option value="rejected">Rejected</option>
            </Select>
          </Field>
        }
      >
        <DataList
          label="Refunds"
          rows={refunds}
          rowKey={(r) => r.id}
          loading={!refunds && !error}
          error={error}
          onRetry={load}
          empty={{ title: status ? 'No refunds with that status' : 'No refunds yet', body: status ? 'Try a different filter.' : 'Refunds are requested from a booking and show up here for approval.' }}
          columns={[
            { key: 'booking', header: 'Booking', cell: (r) => r.booking?.reference_number ?? '–' },
            { key: 'amount', header: 'Refund', align: 'right', cell: (r) => <Money amount={r.amount} currency={r.currency} /> },
            { key: 'orig', header: 'Original payment', wideOnly: true, cell: (r) => (r.original_payment ? <><Money amount={r.original_payment.amount} currency={r.currency} /> by {PROVIDER[r.original_payment.provider] ?? r.original_payment.provider}</> : '–') },
            { key: 'reason', header: 'Reason', cell: (r) => reasonLabel(r.reason) },
            { key: 'status', header: 'Status', cell: (r) => <RefundStatus value={r.status} /> },
            { key: 'date', header: 'Asked', wideOnly: true, cell: (r) => formatDateTime(r.created_at) },
            { key: 'act', header: '', cell: actions },
          ]}
          phone={(r) => ({
            title: `${r.booking?.reference_number ?? 'Refund'} · ${reasonLabel(r.reason)}`,
            aside: <Money amount={r.amount} currency={r.currency} className="font-medium" />,
            detail: (
              <>
                <RefundStatus value={r.status} /> {formatDateTime(r.created_at)}
                {actions(r) && <span className="mt-2 block">{actions(r)}</span>}
              </>
            ),
          })}
        />
        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted md:px-5">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {meta.page} of {meta.totalPages}</span>
            <Button variant="secondary" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </Panel>

      <Dialog
        open={!!pending}
        onClose={closeDialog}
        title={dialog?.title ?? ''}
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog}>Cancel</Button>
            <Button variant={pending?.action === 'reject' ? 'danger' : 'primary'} loading={!!pending && busyId === pending.refund.id} onClick={confirm}>
              {dialog?.button}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-4">
            <p className="text-sm">
              <Money amount={pending.refund.amount} currency={pending.refund.currency} /> for booking {who(pending.refund)}.
              {dialog?.body && ` ${dialog.body}`}
            </p>
            {pending.action === 'reject' && (
              <Field label="Reason">
                <Textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
              </Field>
            )}
            {dialogError && <Notice tone="critical">{dialogError}</Notice>}
          </div>
        )}
      </Dialog>
    </div>
  );
}

function dialogText(action: 'reject' | 'process' | 'settle', paid: boolean | undefined, automatic: boolean) {
  if (action === 'reject') return { title: 'Reject this refund?', button: 'Reject refund', body: '' };
  if (action === 'settle') {
    return paid
      ? { title: 'Mark this refund as paid?', button: 'Mark as paid', body: 'Only do this if your PayFast dashboard shows the refund.' }
      : { title: 'Mark this refund as not paid?', button: 'Mark as not paid', body: 'Only do this if your PayFast dashboard shows no refund, or the guest could be paid twice. You can then ask for it again.' };
  }
  return automatic
    ? { title: 'Pay this refund out?', button: 'Pay out refund', body: 'PayFast sends the money back to the guest. This cannot be undone.' }
    : { title: 'Have you paid the guest?', button: 'Yes, record it', body: 'Pay the guest from your bank first. This only records the refund, it does not move any money.' };
}

function RefundStatus({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, 'neutral' as Tone];
  return <Status value={value} label={label} tone={tone} />;
}
