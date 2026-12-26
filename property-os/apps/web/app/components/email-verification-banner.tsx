'use client';

import { useState } from 'react';
import { useAuth } from '../lib/auth-context';
import { api } from '../lib/api';

/**
 * Nag banner shown to signed-in users who haven't verified their email.
 * Mount it inside the dashboard layout (above the page content).
 */
export function EmailVerificationBanner() {
  const { user } = useAuth();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // Nothing to show until we know the user, and only when unverified.
  if (!user || user.emailVerified !== false) return null;

  const resend = async () => {
    setSending(true);
    setError('');
    try {
      await api.post('/auth/resend-verification');
      setSent(true);
    } catch (err: any) {
      setError(err?.message || 'Could not send the verification email. Please try again.');
    }
    setSending(false);
  };

  return (
    <div className="mb-4 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      <div className="text-sm text-warning">
        <span className="font-medium">Please verify your email address.</span>{' '}
        <span className="text-warning/90">Check your inbox for the verification link to unlock everything.</span>
      </div>
      <div className="text-sm">
        {sent ? (
          <span className="text-warning/90">Verification email sent.</span>
        ) : (
          <button
            type="button"
            onClick={resend}
            disabled={sending}
            className="font-medium text-warning underline hover:no-underline disabled:opacity-50"
          >
            {sending ? 'Sending...' : 'Resend email'}
          </button>
        )}
        {error && <span className="block text-danger text-xs mt-1">{error}</span>}
      </div>
    </div>
  );
}
