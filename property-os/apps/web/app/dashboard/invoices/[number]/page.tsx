'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { Button, ErrorState, LinkButton, Money, Skeleton, Status } from '../../../components/ui';
import type { Tone } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth-context';
import { formatDate } from '../../../lib/format';

interface InvoiceLineItem {
  description: string;
  quantity: number;
  unit_price: number;
  total: number;
}

interface InvoiceData {
  id: string;
  invoice_number: string;
  invoice_type: string;
  status: string;
  issue_date: string;
  due_date: string;
  subtotal: number;
  vat_rate: number;
  vat_amount: number;
  total: number;
  currency: string;
  amount_paid: number;
  line_items: InvoiceLineItem[];
  guest_details: { name: string; email: string; phone?: string; address?: string };
  property_details: { name: string; address: string; email?: string; phone?: string; vat_number?: string };
  booking?: { reference_number: string; check_in: string; check_out: string; nights: number };
}

const STATUS: Record<string, [string, Tone]> = {
  draft: ['Draft', 'neutral'],
  issued: ['Unpaid', 'attention'],
  paid: ['Paid', 'positive'],
  partially_paid: ['Part paid', 'attention'],
  overdue: ['Overdue', 'critical'],
  cancelled: ['Cancelled', 'neutral'],
};

const TITLE: Record<string, string> = { credit_note: 'Credit note', proforma: 'Proforma invoice' };

export default function InvoicePrintPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { property } = useAuth();
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const propertyId = searchParams.get('propertyId') || property?.id;
    const bookingId = searchParams.get('bookingId');
    const number = decodeURIComponent(String(params?.number ?? ''));
    if (!propertyId) return;
    if (!number && !bookingId) {
      setError('This link has no invoice number.');
      return;
    }
    setError('');
    const path =
      number && number !== 'undefined'
        ? `/properties/${propertyId}/invoices/by-number/${encodeURIComponent(number)}`
        : `/properties/${propertyId}/bookings/${bookingId}/invoice`;
    api
      .get<InvoiceData>(path)
      .then(setInvoice)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "The invoice didn't load."));
  }, [params, searchParams, property]);

  useEffect(load, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-3xl">
        <ErrorState title="This invoice didn't load" message={error} onRetry={load} />
      </div>
    );
  }
  if (!invoice) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 rounded-lg border border-border bg-surface p-6" role="status" aria-label="Loading invoice">
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  const cur = invoice.currency;
  const total = Number(invoice.total);
  const vat = Number(invoice.vat_amount);
  const paid = Number(invoice.amount_paid);
  const balanceDue = Math.round((total - paid) * 100) / 100;
  // Older rows stored the gross figure as subtotal, so derive ex-VAT from the total when the parts do not add up.
  const exVat = Math.abs(Number(invoice.subtotal) + vat - total) < 0.02 ? Number(invoice.subtotal) : Math.round((total - vat) * 100) / 100;
  const [statusLabel, statusTone] = STATUS[invoice.status] ?? [invoice.status.replace(/_/g, ' '), 'neutral' as Tone];
  const p = invoice.property_details;
  const g = invoice.guest_details;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <LinkButton href="/dashboard/invoices" variant="quiet">All invoices</LinkButton>
        <Button onClick={() => window.print()} icon={<Printer size={16} aria-hidden />}>Print or save as PDF</Button>
      </div>

      <article className="rounded-lg border border-border bg-surface p-5 print:border-0 print:p-0 print:text-black md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <h1 className="text-2xl font-semibold">{p.name}</h1>
            <div className="mt-1 text-sm text-muted print:text-black">
              <p className="whitespace-pre-line">{p.address}</p>
              {p.phone && <p>{p.phone}</p>}
              {p.email && <p>{p.email}</p>}
              {p.vat_number && <p>VAT number {p.vat_number}</p>}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-xl font-semibold">{TITLE[invoice.invoice_type] ?? (vat > 0 ? 'Tax invoice' : 'Invoice')}</p>
            <p className="mt-1 text-sm text-muted print:text-black">No. {invoice.invoice_number}</p>
            <Status value={invoice.status} label={statusLabel} tone={statusTone} className="mt-2 print:hidden" />
          </div>
        </header>

        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <div>
            <h2 className="text-sm font-medium text-muted print:text-black">Billed to</h2>
            <p className="mt-1 font-medium">{g.name}</p>
            <div className="text-sm text-muted print:text-black">
              {g.email && <p>{g.email}</p>}
              {g.phone && <p>{g.phone}</p>}
              {g.address && <p className="whitespace-pre-line">{g.address}</p>}
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:justify-items-end">
            <dt className="text-muted print:text-black">Issued</dt>
            <dd>{formatDate(invoice.issue_date.slice(0, 10))}</dd>
            <dt className="text-muted print:text-black">Due</dt>
            <dd>{formatDate(invoice.due_date.slice(0, 10))}</dd>
            {invoice.booking && (
              <>
                <dt className="text-muted print:text-black">Booking</dt>
                <dd>{invoice.booking.reference_number}</dd>
                <dt className="text-muted print:text-black">Stay</dt>
                <dd>{formatDate(invoice.booking.check_in)} to {formatDate(invoice.booking.check_out)} ({invoice.booking.nights} {invoice.booking.nights === 1 ? 'night' : 'nights'})</dd>
              </>
            )}
          </dl>
        </div>

        <table className="mt-8 w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-muted print:text-black">
              <th scope="col" className="py-2 font-medium">Description</th>
              <th scope="col" className="w-12 py-2 text-right font-medium">Qty</th>
              <th scope="col" className="hidden w-28 py-2 text-right font-medium sm:table-cell">Price each</th>
              <th scope="col" className="w-28 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {invoice.line_items.map((item, i) => (
              <tr key={i}>
                <td className="py-3 pr-2">{item.description}</td>
                <td className="py-3 text-right tabular">{item.quantity}</td>
                <td className="hidden py-3 text-right sm:table-cell"><Money amount={item.unit_price} currency={cur} /></td>
                <td className="py-3 text-right"><Money amount={item.total} currency={cur} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-6 w-full max-w-xs space-y-2 text-sm">
          {vat > 0 && <Row label="Subtotal before VAT" amount={exVat} currency={cur} />}
          {vat > 0 && <Row label={`VAT at ${invoice.vat_rate}%`} amount={vat} currency={cur} />}
          <Row label="Total" amount={total} currency={cur} strong />
          {paid > 0 && <Row label="Paid so far" amount={-paid} currency={cur} />}
          {balanceDue > 0 && <Row label="Still to pay" amount={balanceDue} currency={cur} strong />}
        </dl>

        <p className="mt-10 border-t border-border pt-4 text-center text-sm text-muted print:text-black">Thank you for staying at {p.name}.</p>
      </article>
    </div>
  );
}

function Row({ label, amount, currency, strong }: { label: string; amount: number; currency: string; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between border-t border-border pt-2 font-semibold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd><Money amount={amount} currency={currency} /></dd>
    </div>
  );
}
