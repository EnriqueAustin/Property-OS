'use client';

import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Textarea } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import type { Stay } from './types';

interface AskQuestionProps {
  open: boolean;
  onClose: () => void;
  slug: string;
  propertyName: string;
  stay: Stay;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{7,30}$/;

export function AskQuestion({ open, onClose, slug, propertyName, stay }: AskQuestionProps) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '' });
  const [trap, setTrap] = useState('');
  const [errors, setErrors] = useState<{ name?: string; contact?: string; email?: string; phone?: string }>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = async () => {
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'Please tell us your name.';
    if (!form.email.trim() && !form.phone.trim()) next.contact = 'Give an email address or a phone number so they can reply.';
    if (form.email.trim() && !EMAIL.test(form.email.trim())) next.email = 'Please check the email address.';
    if (form.phone.trim() && !PHONE.test(form.phone.trim())) next.phone = 'Please check the phone number.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }

    setSending(true);
    setError('');
    try {
      await guestRequest(`/public/properties/${slug}/enquiries`, {
        method: 'POST',
        body: {
          guestName: form.name.trim(),
          email: form.email.trim() || undefined,
          phone: form.phone.trim() || undefined,
          message: form.message.trim() || undefined,
          checkIn: stay.checkIn || undefined,
          checkOut: stay.checkOut && stay.checkOut > stay.checkIn ? stay.checkOut : undefined,
          guestCount: stay.adults + stay.children,
          website: trap,
        },
      });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    }
    setSending(false);
  };

  const close = () => {
    onClose();
    if (sent) setSent(false);
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Ask a question"
      footer={
        sent ? (
          <Button onClick={close}>Close</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button onClick={submit} loading={sending}>
              Send question
            </Button>
          </>
        )
      }
    >
      {sent ? (
        <Notice tone="positive">
          Thank you. {propertyName} has your question and will reply to the {form.email.trim() ? 'email address' : 'phone number'} you gave.
        </Notice>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Send {propertyName} a message. {stay.checkIn && stay.checkOut ? 'We will include the dates you chose. ' : ''}Nothing is booked.
          </p>
          <Field label="Your name" error={errors.name}>
            <Input value={form.name} onChange={set('name')} autoComplete="name" />
          </Field>
          <Field label="Email" error={errors.email ?? errors.contact} hint="Email or phone, whichever you prefer.">
            <Input type="email" value={form.email} onChange={set('email')} autoComplete="email" />
          </Field>
          <Field label="Phone" error={errors.phone} optional>
            <Input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="+27 82 123 4567" />
          </Field>
          <Field label="Your question" optional>
            <Textarea value={form.message} onChange={set('message')} rows={4} maxLength={4000} />
          </Field>
          <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden>
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </label>
          </div>
          {error && <Notice tone="critical">{error}</Notice>}
        </div>
      )}
    </Dialog>
  );
}
