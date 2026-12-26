'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { LinkButton } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';

type Status = 'verifying' | 'success' | 'error';

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState<Status>('verifying');
  const [message, setMessage] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) {
      setStatus('error');
      setMessage('This verification link is missing or incomplete.');
      return;
    }
    api
      .post('/auth/verify-email', { token })
      .then(() => setStatus('success'))
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error && err.message ? err.message : 'This verification link is invalid or has expired.');
      });
  }, [token]);

  if (status === 'verifying') {
    return (
      <AuthShell title="Checking your email">
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> One moment.
        </p>
      </AuthShell>
    );
  }

  if (status === 'success') {
    return (
      <AuthShell title="Email confirmed" description="Thanks, your email address is confirmed.">
        <LinkButton href="/dashboard" className="w-full">Open dashboard</LinkButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="We could not confirm your email" description={message}>
      <p className="text-sm text-muted">
        You can ask for a new link in your security settings after you sign in.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        <LinkButton href="/dashboard/security">Open security settings</LinkButton>
        <LinkButton href="/login" variant="secondary">Go to sign in</LinkButton>
      </div>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailInner />
    </Suspense>
  );
}
