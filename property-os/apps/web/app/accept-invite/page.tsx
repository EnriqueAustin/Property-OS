'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../lib/api';
import { Button, Field, Input, LinkButton, Notice } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';

function AcceptInviteForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setFieldError('Use at least 8 characters.');
      return;
    }
    setFieldError('');
    setLoading(true);
    try {
      await api.post('/auth/accept-invite', { token, password });
      api.setToken('cookie');
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'This invitation is invalid or has expired. Ask the owner to send it again.');
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="This invitation does not work" description="The link is missing or incomplete. Ask the property owner to send it again.">
        <LinkButton href="/login" variant="secondary" className="w-full">Go to sign in</LinkButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Join your team" description="Choose a password to activate your account.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="New password" hint="At least 8 characters." error={fieldError}>
          <Input
            name="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" loading={loading} className="w-full">Activate account</Button>
      </form>
    </AuthShell>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteForm />
    </Suspense>
  );
}
