'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/api';
import { Button, Field, Input, LinkButton, Notice } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'We could not send the email. Please try again.');
    }
    setLoading(false);
  };

  if (sent) {
    return (
      <AuthShell title="Check your email">
        <p className="text-sm">
          If an account exists for <strong className="break-all">{email.trim()}</strong>, we have sent a link to choose a new
          password. It can take a few minutes to arrive, so check your spam folder too.
        </p>
        <LinkButton href="/login" variant="secondary" className="mt-5 w-full">Back to sign in</LinkButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      description="Enter the email you sign in with and we will send you a link."
      footer={<Link href="/login" className="font-medium text-primary hover:underline">Back to sign in</Link>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Email">
          <Input
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button type="submit" loading={loading} className="w-full">Send reset link</Button>
      </form>
    </AuthShell>
  );
}
