'use client';

import { useState } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { Button, Field, Input, Notice, Panel, Status } from '../../components/ui';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { errorMessage, guestRequest, requestAccessLink } from '../../components/guest/guest-api';

interface LookupFormProps {
  initialReference: string;
  /** Shown above the form, such as an expired link. */
  notice?: string;
}

interface Minimal {
  referenceNumber: string;
  status: string;
  propertyName?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LookupForm({ initialReference, notice }: LookupFormProps) {
  const [reference, setReference] = useState(initialReference);
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<{ reference?: string; email?: string }>({});
  const [error, setError] = useState('');
  const [finding, setFinding] = useState(false);
  const [minimal, setMinimal] = useState<Minimal | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!reference.trim()) next.reference = 'Enter your booking reference. It is in your booking email.';
    if (!email.trim()) next.email = 'Enter the email address you booked with.';
    else if (!EMAIL.test(email.trim())) next.email = 'This email address does not look right.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }
    setError('');
    setMinimal(null);
    setSent(false);
    setFinding(true);
    try {
      const data = await guestRequest<Minimal & { found: boolean; message?: string }>('/public/bookings/lookup', {
        method: 'POST',
        body: { referenceNumber: reference.trim(), email: email.trim() },
      });
      if (data.found) setMinimal(data);
      else setError(data.message || 'No booking matches those details. Check them and try again.');
    } catch (err) {
      setError(errorMessage(err, 'We could not find that booking. Check your details.'));
    }
    setFinding(false);
  };

  const sendLink = async () => {
    setSending(true);
    setError('');
    try {
      await requestAccessLink(reference.trim(), email.trim());
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, 'We could not send the link. Please try again shortly.'));
    }
    setSending(false);
  };

  return (
    <Panel title="Find your booking" description="Use the reference and email address from your booking email.">
      <form onSubmit={find} className="space-y-4" noValidate>
        {notice && <Notice tone="attention">{notice}</Notice>}
        <Field label="Booking reference" error={errors.reference}>
          <Input value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" />
        </Field>
        <Field label="Email address" error={errors.email}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
        <Button type="submit" className="w-full" loading={finding}>
          Find my booking
        </Button>
      </form>

      {minimal && !sent && (
        <div className="mt-5 space-y-3 border-t border-border pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-muted">Booking {minimal.referenceNumber}</p>
              {minimal.propertyName && <p className="font-medium">{minimal.propertyName}</p>}
            </div>
            <Status value={minimal.status} />
          </div>
          <p className="text-sm text-muted">To see the details, pay, check in, change or cancel, we email a one-time link to the address on your booking.</p>
          <Button className="w-full" onClick={sendLink} loading={sending} icon={<Mail size={18} aria-hidden />}>
            Email me a secure link
          </Button>
        </div>
      )}

      {sent && (
        <Notice tone="positive" className="mt-5">
          <span className="inline-flex items-start gap-2">
            <KeyRound size={16} className="mt-0.5 shrink-0" aria-hidden />
            If a booking matches those details, a secure link has been emailed to the address on file. It expires in 30 minutes and can only be used once.
          </span>
        </Notice>
      )}
    </Panel>
  );
}
