'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataList, Dialog, Field, Money, Notice, PageHeader, Panel, Select, Status } from '../../components/ui';
import type { Tone } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';

interface Invoice {
  id: string;
  invoice_number: string;
  invoice_type: string;
  status: string;
  issue_date: string;
  total: number;
  amount_paid: number;
  currency: string;
  guest_details: { name: string; email: string } | null;
  booking: { reference_number: string } | null;
}

interface Meta {
  page: number;
  totalPages: number;
  total: number;
}

const STATUS: Record<string, [string, Tone]> = {
  draft: ['Draft', 'neutral'],
  issued: ['Unpaid', 'attention'],
  paid: ['Paid', 'positive'],
  partially_paid: ['Part paid', 'attention'],
  overdue: ['Overdue', 'critical'],
  cancelled: ['Cancelled', 'neutral'],
};

const TYPE: Record<string, string> = { tax_invoice: 'Tax invoice', proforma: 'Proforma', credit_note: 'Credit note' };
const typeLabel = (t: string) => TYPE[t] ?? t.replace(/_/g, ' ');

export default function InvoicesPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ page: 1, totalPages: 1, total: 0 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setInvoices(null);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    try {
      const res = await api.get<{ data: Invoice[]; meta: Meta }>(`/properties/${propertyId}/invoices?${params}`);
      setInvoices(res.data ?? []);
      setMeta(res.meta ?? { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invoices didn't load.");
    }
  }, [propertyId, page, status]);

  useEffect(() => { void load(); }, [load]);

  const closeCancel = () => {
    setCancelling(null);
    setCancelError('');
  };

  const cancelInvoice = async () => {
    if (!propertyId || !cancelling) return;
    setBusy(true);
    setCancelError('');
    try {
      await api.patch(`/properties/${propertyId}/invoices/${cancelling.id}/cancel`);
      closeCancel();
      await load();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "The invoice wasn't cancelled.");
    } finally {
      setBusy(false);
    }
  };

  const canCancel = can('payments:manage');
  const open = (inv: Invoice) => `/dashboard/invoices/${encodeURIComponent(inv.invoice_number)}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Invoices" description="Tax invoices, proforma invoices and credit notes. Make one from a booking." />

      <Panel
        flush
        title="All invoices"
        description={status ? `Showing ${STATUS[status]?.[0].toLowerCase() ?? status} invoices, newest first.` : 'Newest first. Open one to print it or save it as a PDF.'}
        actions={
          <Field label="Show" className="w-44">
            <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All invoices</option>
              <option value="issued">Unpaid</option>
              <option value="paid">Paid</option>
              <option value="partially_paid">Part paid</option>
              <option value="overdue">Overdue</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
        }
      >
        <DataList
          label="Invoices"
          rows={invoices}
          rowKey={(i) => i.id}
          loading={!invoices && !error}
          error={error}
          onRetry={load}
          href={open}
          openLabel={(i) => `Open invoice ${i.invoice_number}`}
          empty={{ title: status ? 'No invoices with that status' : 'No invoices yet', body: status ? 'Try a different filter.' : 'Open a booking and choose to make an invoice.' }}
          columns={[
            { key: 'number', header: 'Invoice', cell: (i) => i.invoice_number },
            { key: 'type', header: 'Type', cell: (i) => typeLabel(i.invoice_type) },
            { key: 'guest', header: 'Billed to', cell: (i) => i.guest_details?.name ?? '–' },
            { key: 'booking', header: 'Booking', wideOnly: true, cell: (i) => i.booking?.reference_number ?? '–' },
            { key: 'issued', header: 'Issued', cell: (i) => formatDate(i.issue_date.slice(0, 10)) },
            { key: 'status', header: 'Status', cell: (i) => <InvoiceStatus value={i.status} /> },
            { key: 'total', header: 'Total', align: 'right', cell: (i) => <Money amount={i.total} currency={i.currency} /> },
            {
              key: 'act',
              header: '',
              cell: (i) =>
                canCancel && i.status !== 'cancelled' ? (
                  <Button size="sm" variant="quiet" onClick={() => setCancelling(i)} aria-label={`Cancel invoice ${i.invoice_number}`}>Cancel</Button>
                ) : null,
            },
          ]}
          phone={(i) => ({
            title: `${i.guest_details?.name ?? i.invoice_number}`,
            aside: <Money amount={i.total} currency={i.currency} className="font-medium" />,
            detail: (
              <>
                {i.invoice_number} · {typeLabel(i.invoice_type)} · {formatDate(i.issue_date.slice(0, 10))} <InvoiceStatus value={i.status} />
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
        open={!!cancelling}
        onClose={closeCancel}
        title={cancelling ? `Cancel invoice ${cancelling.invoice_number}?` : 'Cancel invoice'}
        footer={
          <>
            <Button variant="secondary" onClick={closeCancel}>Keep invoice</Button>
            <Button variant="danger" loading={busy} onClick={cancelInvoice}>Cancel invoice</Button>
          </>
        }
      >
        {cancelling && (
          <div className="space-y-3">
            <p className="text-sm">
              {typeLabel(cancelling.invoice_type)} for {cancelling.guest_details?.name ?? 'this guest'},{' '}
              <Money amount={cancelling.total} currency={cancelling.currency} />. A cancelled invoice stays on record but no longer counts.
            </p>
            {cancelError && <Notice tone="critical">{cancelError}</Notice>}
          </div>
        )}
      </Dialog>
    </div>
  );
}

function InvoiceStatus({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, 'neutral' as Tone];
  return <Status value={value} label={label} tone={tone} />;
}
