'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { Button, Field, Input, LinkButton, Notice, Skeleton } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';
import { roleLabel } from '../dashboard/staff/roles';

interface Invitation {
  propertyName: string;
  email: string;
  role: string;
  needsPassword: boolean;
}

const messageOf = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'That did not work. Try again.';

function openProperty(propertyId: string) {
  api.setToken('cookie');
  try {
    localStorage.setItem('pos_property_id', propertyId);
  } catch {
    // Storage can be blocked; the dashboard then opens their first property.
  }
  window.location.href = '/dashboard';
}

function AcceptInvite() {
  const token = useSearchParams().get('token') || '';
  const { user, loading: loadingUser } = useAuth();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [linkError, setLinkError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'accept' | 'decline' | 'switch' | null>(null);

  const load = useCallback(async () => {
    setLinkError('');
    try {
      setInvitation(await api.post<Invitation>('/auth/invitation', { token }));
    } catch (err) {
      setLinkError(messageOf(err));
      setCanRetry(!(err instanceof ApiError) || err.status === 0 || err.status === 429 || err.status >= 500);
    }
  }, [token]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  const run = async (kind: 'accept' | 'decline', action: () => Promise<void>) => {
    setBusy(kind);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(messageOf(err));
      // The account may have got a password, or the link may have been used, in another tab.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) void load();
    }
    setBusy(null);
  };

  const acceptWithPassword = (password: string) =>
    run('accept', async () => {
      const res = await api.post<{ propertyId: string }>('/auth/accept-invite', { token, password });
      openProperty(res.propertyId);
    });
  const accept = () =>
    run('accept', async () => {
      const res = await api.post<{ propertyId: string }>('/auth/invitation/accept', { token });
      openProperty(res.propertyId);
    });
  const decline = () =>
    run('decline', async () => {
      await api.post('/auth/invitation/decline', { token });
      setDeclined(true);
    });

  const signInUrl = `/login?returnTo=${encodeURIComponent(`/accept-invite?token=${token}`)}`;
  const switchAccount = async () => {
    setBusy('switch');
    await api.logout();
    window.location.href = signInUrl;
  };

  if (!token || linkError) {
    return (
      <AuthShell
        title={canRetry ? "The invitation didn't load" : 'This invitation does not work'}
        description={linkError || 'The link is missing or incomplete. Ask the property to send it again.'}
      >
        {canRetry ? (
          <Button className="w-full" onClick={load}>Try again</Button>
        ) : (
          <LinkButton href="/login" variant="secondary" className="w-full">Go to sign in</LinkButton>
        )}
      </AuthShell>
    );
  }

  if (declined) {
    return (
      <AuthShell title="Invitation declined" description="You were not added. You can close this page.">
        <LinkButton href="/" variant="secondary" className="w-full">Go to the home page</LinkButton>
      </AuthShell>
    );
  }

  if (!invitation || loadingUser) {
    return (
      <AuthShell title="Your invitation">
        <div role="status" aria-label="Loading" className="space-y-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-11 w-full" />
        </div>
      </AuthShell>
    );
  }

  const { propertyName, email, role, needsPassword } = invitation;
  const signedInAsInvited = user?.email.toLowerCase() === email.toLowerCase();
  const declineButton = (
    <Button variant="quiet" className="w-full" loading={busy === 'decline'} disabled={!!busy} onClick={decline}>
      Decline
    </Button>
  );

  return (
    <AuthShell
      title={`Join ${propertyName}`}
      description={<>You are invited as <span className="font-medium text-ink">{roleLabel(role)}</span>, using <span className="break-all font-medium text-ink">{email}</span>.</>}
    >
      <div className="space-y-3">
        {error && <Notice tone="critical">{error}</Notice>}
        {needsPassword ? (
          <PasswordForm email={email} busy={busy === 'accept'} disabled={!!busy} onSubmit={acceptWithPassword} />
        ) : signedInAsInvited ? (
          <Button className="w-full" loading={busy === 'accept'} disabled={!!busy} onClick={accept}>Accept and join</Button>
        ) : user ? (
          <>
            <Notice tone="attention">You are signed in as <span className="break-all">{user.email}</span>. Only the invited address can accept.</Notice>
            <Button className="w-full" loading={busy === 'switch'} disabled={!!busy} onClick={switchAccount}>Sign out and switch account</Button>
          </>
        ) : (
          <>
            <p className="text-sm">You already have an account with this address. Sign in, then accept.</p>
            <LinkButton href={signInUrl} className="w-full">Sign in</LinkButton>
          </>
        )}
        {declineButton}
      </div>
    </AuthShell>
  );
}

interface PasswordFormProps {
  email: string;
  busy: boolean;
  disabled: boolean;
  onSubmit: (password: string) => void;
}

function PasswordForm({ email, busy, disabled, onSubmit }: PasswordFormProps) {
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || !/[A-Z]/.test(password) || !/\d/.test(password)) {
      setFieldError('Use at least 8 characters, with a capital letter and a number.');
      return;
    }
    setFieldError('');
    onSubmit(password);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <Field label="Choose a password" hint="At least 8 characters, with a capital letter and a number." error={fieldError}>
        <Input
          name="new-password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <Button type="submit" loading={busy} disabled={disabled} className="w-full">Accept and join</Button>
    </form>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvite />
    </Suspense>
  );
}
