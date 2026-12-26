'use client';

import { Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../lib/auth-context';
import { Button, Field, Input, Notice } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';
import GoogleButton from '../components/marketing/google-button';

const CHALLENGE_KEY = 'pos_2fa_challenge';

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const { login, verifyTwoFactor } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionExpired = searchParams.get('expired') === '1';
  const returnTo = searchParams.get('returnTo');
  const googleFailed = searchParams.get('error') === 'google';

  // A Google sign-in that needs 2FA stashes its challenge token here, which keeps it out of the URL.
  useEffect(() => {
    try {
      const stashed = sessionStorage.getItem(CHALLENGE_KEY);
      if (stashed) {
        sessionStorage.removeItem(CHALLENGE_KEY);
        setChallengeToken(stashed);
      }
    } catch {
      // Storage can be blocked; the user just signs in again.
    }
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await login(email.trim(), password);
      if (result.twoFactorRequired && result.challengeToken) {
        setChallengeToken(result.challengeToken);
      } else {
        router.push(returnTo || '/dashboard');
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'We could not sign you in. Check your email and password, then try again.');
    }
    setLoading(false);
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setError('');
    setLoading(true);
    try {
      await verifyTwoFactor(challengeToken, code.trim());
      router.push(returnTo || '/dashboard');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'That code did not work. Check it and try again.');
    }
    setLoading(false);
  };

  if (challengeToken) {
    return (
      <AuthShell
        title="Enter your code"
        description="Open your authenticator app and type the 6-digit code, or use one of your recovery codes."
      >
        <form onSubmit={handleVerify} className="space-y-4">
          {error && <Notice tone="critical">{error}</Notice>}
          <Field label="Authentication code">
            <Input
              name="code"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="tracking-widest"
            />
          </Field>
          <Button type="submit" loading={loading} className="w-full">Verify and sign in</Button>
          <Button
            variant="quiet"
            className="w-full"
            onClick={() => { setChallengeToken(null); setCode(''); setError(''); }}
          >
            Back to sign in
          </Button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in"
      footer={<>New here? <Link href="/register" className="font-medium text-primary hover:underline">Start your free trial</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {sessionExpired && !error && <Notice tone="attention">You were signed out. Sign in again to carry on.</Notice>}
        {googleFailed && !error && <Notice tone="critical">Google sign-in did not finish. Try again, or sign in with your email and password.</Notice>}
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

        <Field label="Password">
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>

        <Button type="submit" loading={loading} className="w-full">Sign in</Button>

        <p className="text-center text-sm">
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
            Forgot your password?
          </Link>
        </p>

        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
          <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
        </div>

        <GoogleButton label="Sign in with Google" />
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
