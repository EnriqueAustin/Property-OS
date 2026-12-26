'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '../lib/api';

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
      setMessage('This verification link is missing or invalid.');
      return;
    }
    api
      .post('/auth/verify-email', { token })
      .then(() => {
        setStatus('success');
      })
      .catch((err: any) => {
        setStatus('error');
        setMessage(err?.message || 'This verification link is invalid or has expired.');
      });
  }, [token]);

  return (
    <div className="w-full max-w-sm">
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-primary">Property OS</h1>
        <p className="text-sm text-muted mt-1">Email verification</p>
      </div>

      <div className="bg-white rounded-xl border border-border shadow-sm p-6 space-y-4 text-center">
        {status === 'verifying' && (
          <>
            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm text-muted">Verifying your email...</p>
          </>
        )}

        {status === 'success' && (
          <>
            <div className="w-12 h-12 rounded-full bg-accent/10 flex items-center justify-center mx-auto">
              <svg className="w-6 h-6 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-lg font-semibold">Email verified</h2>
            <p className="text-sm text-muted">Thanks — your email address is now confirmed.</p>
            <Link
              href="/dashboard"
              className="inline-block px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark transition"
            >
              Go to dashboard
            </Link>
          </>
        )}

        {status === 'error' && (
          <>
            <h2 className="text-lg font-semibold text-danger">Verification failed</h2>
            <p className="text-sm text-muted">{message}</p>
            <p className="text-sm text-muted">
              You can request a new link from{' '}
              <Link href="/dashboard/security" className="text-primary hover:underline">your security settings</Link>.
            </p>
            <Link href="/login" className="inline-block text-sm text-primary hover:underline">
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4">
      <Suspense fallback={
        <div className="text-center">
          <p className="text-sm text-muted">Loading...</p>
        </div>
      }>
        <VerifyEmailInner />
      </Suspense>
    </div>
  );
}
