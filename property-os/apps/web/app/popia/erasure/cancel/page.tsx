'use client';

import { useState } from 'react';
import { api } from '../../../lib/api';
import { Button, Field, Input, Notice } from '../../../components/ui';
import AuthShell from '../../../components/marketing/auth-shell';

export default function CancelErasurePage() {
  const [referenceNumber, setReferenceNumber] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>('/public/data/erasure/cancel', {
        referenceNumber: referenceNumber.trim(),
        email: email.trim(),
      });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'We could not cancel the request. Check the details and try again.');
    }
    setLoading(false);
  };

  if (message) {
    return <AuthShell title="Request cancelled" description={message}>{null}</AuthShell>;
  }

  return (
    <AuthShell title="Cancel data erasure" description="Enter the booking reference and email you used for the request.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Booking reference">
          <Input name="reference" autoComplete="off" required value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Button type="submit" loading={loading} className="w-full">Cancel erasure request</Button>
      </form>
    </AuthShell>
  );
}
