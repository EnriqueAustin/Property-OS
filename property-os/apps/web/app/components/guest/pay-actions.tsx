'use client';

import { useEffect, useState } from 'react';
import { Building2, CreditCard } from 'lucide-react';
import { Button, Notice } from '../ui';
import { Rows } from './rows';
import { CopyButton } from './copy-button';
import { errorMessage, guestRequest } from './guest-api';
import { formatCurrency, formatDateTime } from '../../lib/format';

interface EftDetails {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  branchCode: string;
  reference: string;
}

interface Methods {
  payfast: boolean;
  snapscan: boolean;
  eft: boolean;
  testMode?: boolean;
}

interface InitiateResult {
  redirectUrl?: string;
  eftDetails?: EftDetails;
  status?: string;
  holdExpiresAt?: string | null;
  depositAmount?: number;
}

interface PayActionsProps {
  token: string;
  /** What this payment settles, for the button label. */
  amount: number;
  paymentType: 'deposit' | 'balance';
  currency?: string;
  /** Called when paying by EFT extends the hold. */
  onHoldChange?: (holdExpiresAt: string | null) => void;
}

export function PayActions({ token, amount, paymentType, currency, onHoldChange }: PayActionsProps) {
  const [methods, setMethods] = useState<Methods | null>(null);
  const [methodsError, setMethodsError] = useState('');
  const [working, setWorking] = useState<'payfast' | 'snapscan' | 'eft' | null>(null);
  const [error, setError] = useState('');
  const [eft, setEft] = useState<{ details: EftDetails; holdExpiresAt: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    guestRequest<Methods>('/public/payments/methods', { token })
      .then((m) => !cancelled && setMethods(m))
      .catch((err) => !cancelled && setMethodsError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const start = async (method: 'payfast' | 'snapscan' | 'eft') => {
    setWorking(method);
    setError('');
    try {
      const result = await guestRequest<InitiateResult>('/public/payments/initiate', {
        method: 'POST',
        token,
        body: { paymentType: method === 'payfast' ? paymentType : method },
      });
      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }
      if (result.eftDetails) {
        const holdExpiresAt = result.holdExpiresAt ?? null;
        setEft({ details: result.eftDetails, holdExpiresAt });
        onHoldChange?.(holdExpiresAt);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
    setWorking(null);
  };

  if (eft) {
    const { details, holdExpiresAt } = eft;
    return (
      <div>
        <h3 className="text-base font-semibold">Pay by EFT</h3>
        <p className="mb-2 text-sm text-muted">Make a transfer from your bank app using these details.</p>
        <Rows
          rows={[
            { label: 'Amount', value: <span className="tabular font-semibold">{formatCurrency(amount, currency)}</span>, strong: true },
            { label: 'Bank', value: details.bankName },
            { label: 'Account holder', value: details.accountHolder },
            {
              label: 'Account number',
              value: (
                <span className="inline-flex items-center gap-1">
                  <span className="tabular font-medium">{details.accountNumber}</span>
                  <CopyButton text={details.accountNumber} label="account number" />
                </span>
              ),
            },
            { label: 'Branch code', value: <span className="tabular font-medium">{details.branchCode}</span> },
            {
              label: 'Payment reference',
              value: (
                <span className="inline-flex items-center gap-1">
                  <span className="tabular whitespace-nowrap font-semibold">{details.reference}</span>
                  <CopyButton text={details.reference} label="payment reference" />
                </span>
              ),
            },
          ]}
        />
        <Notice tone="attention" className="mt-4">
          Use <strong className="font-semibold">{details.reference}</strong> exactly as the reference, so we can match your payment.
          {holdExpiresAt
            ? ` Your room is held until ${formatDateTime(holdExpiresAt)}. The booking is confirmed once we see the payment.`
            : ' The booking is confirmed once we see the payment.'}
        </Notice>
      </div>
    );
  }

  if (methodsError) return <Notice tone="critical">{methodsError}</Notice>;

  const none = methods && !methods.payfast && !methods.snapscan && !methods.eft;
  return (
    <div className="space-y-3">
      {error && <Notice tone="critical">{error}</Notice>}
      {none && <Notice tone="info">You cannot pay online for this property yet. They have been told and will contact you to arrange payment.</Notice>}
      {methods?.testMode && (
        <Notice tone="attention">Card payments are in test mode, so no real money is taken. Please contact the property to pay.</Notice>
      )}
      {(!methods || methods.payfast) && (
        <div>
          <Button
            className="w-full"
            loading={working === 'payfast'}
            disabled={!methods || working !== null}
            onClick={() => start('payfast')}
            icon={<CreditCard size={18} aria-hidden />}
          >
            Pay {formatCurrency(amount, currency)} with PayFast
          </Button>
          <p className="mt-1.5 text-center text-xs text-muted">You will go to PayFast&apos;s secure page, then come back here.</p>
        </div>
      )}
      {methods?.snapscan && (
        <Button variant="secondary" className="w-full" loading={working === 'snapscan'} disabled={working !== null} onClick={() => start('snapscan')}>
          Pay with SnapScan
        </Button>
      )}
      {(!methods || methods.eft) && (
        <Button
          variant="secondary"
          className="w-full"
          loading={working === 'eft'}
          disabled={!methods || working !== null}
          onClick={() => start('eft')}
          icon={<Building2 size={18} aria-hidden />}
        >
          Pay by EFT instead
        </Button>
      )}
    </div>
  );
}
