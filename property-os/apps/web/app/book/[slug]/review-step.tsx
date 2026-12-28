'use client';

import { useState } from 'react';
import { Button, Field, Input, Notice, Panel } from '../../components/ui';
import { Rows, type Row } from '../../components/guest/rows';
import { Consent } from '../../components/guest/consent';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { formatCurrency } from '../../lib/format';
import { cancellationLabel, plural, type Totals } from './pricing';
import type { Availability, Choice, Extra, Promo, PropertyInfo } from './types';

interface ReviewStepProps {
  property: PropertyInfo;
  choice: Choice;
  availability: Availability;
  extras: Extra[];
  extraPrices: Record<string, number>;
  totals: Totals;
  promo: Promo;
  onPromoChange: (code: string) => void;
  onApplyPromo: () => Promise<void>;
  consent: boolean;
  onConsent: (checked: boolean) => void;
  submitting: boolean;
  error: string;
  onSubmit: () => void;
}

export function ReviewStep({ property, choice, availability, extras, extraPrices, totals, promo, onPromoChange, onApplyPromo, consent, onConsent, submitting, error, onSubmit }: ReviewStepProps) {
  const [applying, setApplying] = useState(false);
  const [consentError, setConsentError] = useState('');
  const currency = property.currency;
  const holds = totals.deposit > 0;
  const plan = choice.plan;
  const policy = property.cancellationPolicy;

  const apply = async () => {
    setApplying(true);
    await onApplyPromo();
    setApplying(false);
  };

  const submit = () => {
    if (!consent) {
      setConsentError('Please tick this box to continue.');
      focusFirstInvalid();
      return;
    }
    setConsentError('');
    onSubmit();
  };

  const rows: Row[] = [{ label: `Room, ${plural(availability.nights, 'night')}`, value: formatCurrency(totals.room, currency) }];
  if (plan && totals.planChange !== 0) rows.push({ label: `${plan.name} (${plan.priceModifierPercent > 0 ? '+' : ''}${plan.priceModifierPercent}%)`, value: formatCurrency(totals.planChange, currency) });
  extras.forEach((e) => rows.push({ label: e.name, value: `+${formatCurrency(extraPrices[e.id] ?? 0, currency)}` }));
  if (totals.discount > 0) rows.push({ label: 'Promo code', value: `-${formatCurrency(totals.discount, currency)}`, tone: 'positive' });
  if (totals.levy > 0) rows.push({ label: availability.levy?.name || 'Tourism levy', value: formatCurrency(totals.levy, currency) });
  rows.push({ label: 'Total for the stay', value: formatCurrency(totals.total, currency), strong: true });
  if (holds) {
    rows.push({ label: `Deposit to hold the room (${property.depositPercentage}%)`, value: formatCurrency(totals.deposit, currency), strong: true });
    rows.push({ label: 'Balance, paid at check-in', value: formatCurrency(totals.balance, currency) });
  }

  return (
    <div className="space-y-4">
      <Panel title="Price">
        <Rows rows={rows} className="[&_dd]:tabular" />
        {holds ? (
          <p className="mt-3 text-sm text-muted">
            Nothing is charged on this page. We hold the room, then show you how to pay the deposit.
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted">No deposit is needed. Your booking is confirmed straight away.</p>
        )}
      </Panel>

      <Panel title="Promo code" description="Optional">
        <div className="flex items-start gap-2">
          <Field label="Promo code" className="flex-1" error={promo.valid === false ? promo.message : undefined} hint={promo.valid ? promo.message : undefined}>
            <Input value={promo.code} onChange={(e) => onPromoChange(e.target.value)} autoCapitalize="characters" className="uppercase" />
          </Field>
          <Button variant="secondary" className="mt-[1.625rem]" onClick={apply} loading={applying}>
            Apply
          </Button>
        </div>
      </Panel>

      <Panel title="Cancellation">
        <div className="space-y-2 text-sm">
          {plan && (
            <p>
              <span className="font-medium">{plan.name}: </span>
              {cancellationLabel(plan.cancellationPolicy)}
              {plan.freeCancellationDays > 0 && ` up to ${plural(plan.freeCancellationDays, 'day')} before check-in`}.
            </p>
          )}
          {policy ? <p className="text-muted">{cancellationLabel(policy)}</p> : !plan && <p className="text-muted">The property has not published a cancellation policy. Ask them before you book.</p>}
        </div>
      </Panel>

      <Panel>
        <div className="space-y-4">
          <Consent checked={consent} onChange={(c) => { onConsent(c); if (c) setConsentError(''); }} error={consentError} hasCancellationPolicy={!!policy} />
          {error && <Notice tone="critical">{error}</Notice>}
          <Button className="w-full" onClick={submit} loading={submitting}>
            {holds ? `Hold this room, deposit ${formatCurrency(totals.deposit, currency)}` : `Book now, ${formatCurrency(totals.total, currency)}`}
          </Button>
          {holds && <p className="text-center text-sm text-muted">The next page shows how to pay the deposit. The booking is confirmed once it is paid.</p>}
        </div>
      </Panel>
    </div>
  );
}
