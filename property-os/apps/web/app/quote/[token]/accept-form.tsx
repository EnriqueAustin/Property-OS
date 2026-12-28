'use client';

import { useState } from 'react';
import { Button, Field, Input, Notice, Panel, Textarea } from '../../components/ui';
import { Consent } from '../../components/guest/consent';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { formatCurrency } from '../../lib/format';
import type { PublicQuote } from './types';

export interface AcceptDetails {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  specialRequests: string;
}

interface AcceptFormProps {
  quote: PublicQuote;
  submitting: boolean;
  error: string;
  onAccept: (details: AcceptDetails) => void;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{7,30}$/;

export function AcceptForm({ quote, submitting, error, onAccept }: AcceptFormProps) {
  const [form, setForm] = useState<AcceptDetails>({ firstName: '', lastName: '', email: '', phone: '', specialRequests: '' });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof AcceptDetails | 'consent', string>>>({});
  const set = (key: keyof AcceptDetails) => (e: { target: { value: string } }) => {
    setForm({ ...form, [key]: e.target.value });
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const holds = quote.depositAmount > 0;

  const submit = () => {
    const next: typeof errors = {};
    if (!form.firstName.trim()) next.firstName = 'Enter your first name.';
    if (!form.lastName.trim()) next.lastName = 'Enter your last name.';
    if (!form.email.trim()) next.email = 'Enter your email address. We send your booking details there.';
    else if (!EMAIL.test(form.email.trim())) next.email = 'This email address does not look right.';
    if (form.phone.trim() && !PHONE.test(form.phone.trim())) next.phone = 'Please check the phone number.';
    if (!consent) next.consent = 'Please tick this box to continue.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }
    onAccept({ ...form, firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(), phone: form.phone.trim() });
  };

  return (
    <Panel title="Accept this quote" description="Fill in your details and the room is held for you.">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Field label="First name" error={errors.firstName}>
            <Input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" />
          </Field>
          <Field label="Last name" error={errors.lastName}>
            <Input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" />
          </Field>
        </div>
        <Field label="Email" error={errors.email}>
          <Input type="email" value={form.email} onChange={set('email')} autoComplete="email" inputMode="email" />
        </Field>
        <Field label="Phone" optional error={errors.phone}>
          <Input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="+27 82 123 4567" />
        </Field>
        <Field label="Special requests" optional>
          <Textarea value={form.specialRequests} onChange={set('specialRequests')} maxLength={2000} />
        </Field>
        <Consent
          checked={consent}
          onChange={(c) => {
            setConsent(c);
            if (c) setErrors((prev) => ({ ...prev, consent: undefined }));
          }}
          error={errors.consent}
          hasCancellationPolicy={!!quote.terms}
        />
        {error && <Notice tone="critical">{error}</Notice>}
        <Button className="w-full" onClick={submit} loading={submitting}>
          {holds ? `Accept and hold the room, deposit ${formatCurrency(quote.depositAmount, quote.currency)}` : `Accept and book, ${formatCurrency(quote.total, quote.currency)}`}
        </Button>
        {holds && <p className="text-center text-sm text-muted">Nothing is charged yet. The next page shows how to pay the deposit, and the booking is confirmed once it is paid.</p>}
      </div>
    </Panel>
  );
}
