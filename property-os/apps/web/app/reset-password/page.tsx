'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../lib/api';
import { Button, Field, Input, LinkButton, Notice } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [success, setSuccess] = useState(false);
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
      await api.post('/auth/reset-password', { token, newPassword: password });
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The reset failed. The link may have expired.');
    }
    setLoading(false);
  };

  if (!token) {
    return (
      <AuthShell title="This link does not work" description="The reset link is missing or incomplete. Ask for a new one.">
        <LinkButton href="/forgot-password" className="w-full">Send a new link</LinkButton>
      </AuthShell>
    );
  }

  if (success) {
    return (
      <AuthShell title="Password changed" description="You can now sign in with your new password.">
        <LinkButton href="/login" className="w-full">Sign in</LinkButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <Notice tone="critical" action={<LinkButton href="/forgot-password" variant="quiet" size="sm">New link</LinkButton>}>
            {error}
          </Notice>
        )}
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
        <Button type="submit" loading={loading} className="w-full">Change password</Button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
