'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button, Dialog, Field, Input, Money, Notice, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { arrivalInWords } from './arrival';

export interface Owed {
  bookingId: string;
  referenceNumber: string;
  checkIn: string;
  balance: number;
  totalPrice: number;
  totalPaid: number;
  currency: string;
  guestName: string | null;
}

interface PaymentLink {
  paymentUrl: string;
  emailed: boolean;
  emailedTo: string | null;
}

const METHODS = [
  { value: 'eft', label: 'EFT received' },
  { value: 'cash', label: 'Cash' },
  { value: 'card_manual', label: 'Card machine' },
];

interface Props {
  propertyId: string;
  owed: Owed | null;
  onClose: () => void;
  onRecorded: () => void;
}

export function CollectDialog({ propertyId, owed, onClose, onRecorded }: Props) {
  const [mode, setMode] = useState<'choose' | 'record'>('choose');
  const [link, setLink] = useState<PaymentLink | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('eft');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const close = () => {
    setMode('choose');
    setLink(null);
    setError('');
    setCopied(false);
    setAmount('');
    setNotes('');
    onClose();
  };

  const sendLink = async () => {
    if (!owed) return;
    setLinkBusy(true);
    setError('');
    try {
      setLink(await api.post<PaymentLink>(`/properties/${propertyId}/bookings/${owed.bookingId}/payment-link`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The payment link couldn't be made.");
    } finally {
      setLinkBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.paymentUrl);
      setCopied(true);
    } catch {
      setError("Your browser wouldn't copy the link. Select it below and copy it by hand.");
    }
  };

  const record = async () => {
    if (!owed) return;
    const value = Number(amount || owed.balance);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter an amount above zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.post(`/properties/${propertyId}/payments/manual`, {
        bookingId: owed.bookingId,
        amount: Math.round(value * 100) / 100,
        paymentType: value >= owed.balance ? 'balance' : 'deposit',
        provider: method,
        notes: notes.trim() || undefined,
      });
      close();
      onRecorded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The payment wasn't saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={!!owed}
      onClose={close}
      title={owed ? `Collect from ${owed.guestName ?? owed.referenceNumber}` : 'Collect payment'}
      footer={
        mode === 'record' ? (
          <>
            <Button variant="secondary" onClick={() => { setMode('choose'); setError(''); }}>Back</Button>
            <Button onClick={record} loading={saving}>Record payment</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={close}>Done</Button>
        )
      }
    >
      {owed && (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Booking {owed.referenceNumber}. {arrivalInWords(owed.checkIn)}. Paid <Money amount={owed.totalPaid} currency={owed.currency} /> of{' '}
            <Money amount={owed.totalPrice} currency={owed.currency} />.
          </p>
          <p className="text-2xl font-semibold">
            <Money amount={owed.balance} currency={owed.currency} /> <span className="text-sm font-normal text-muted">still owed</span>
          </p>
          {error && <Notice tone="critical">{error}</Notice>}

          {mode === 'choose' ? (
            <div className="space-y-3">
              <Button onClick={sendLink} loading={linkBusy} className="w-full">
                {link ? 'Send the link again' : 'Send payment link'}
              </Button>
              <Button variant="secondary" onClick={() => { setMode('record'); setAmount(String(owed.balance)); setError(''); }} className="w-full">
                Record a payment received
              </Button>
              {link && (
                <div className="space-y-2">
                  <Notice tone={link.emailed ? 'positive' : 'attention'}>
                    {link.emailed ? `Emailed to ${link.emailedTo}.` : 'No email went out, so send this link to the guest yourself.'}
                  </Notice>
                  <div className="flex items-center gap-2">
                    <input readOnly value={link.paymentUrl} aria-label="Payment link" className="h-11 min-w-0 flex-1 rounded-md border border-control bg-sunken px-3 text-sm" onFocus={(e) => e.currentTarget.select()} />
                    <Button variant="secondary" onClick={copy} icon={<Copy size={16} aria-hidden />}>{copied ? 'Copied' : 'Copy'}</Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <Field label="Amount received (R)">
                <Input type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="How was it paid?">
                <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                  {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </Select>
              </Field>
              <Field label="Note" optional>
                <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
