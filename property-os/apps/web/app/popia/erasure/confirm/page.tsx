'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../../../lib/api';
import { Button, LinkButton, Notice } from '../../../components/ui';
import AuthShell from '../../../components/marketing/auth-shell';

// Erasure is confirmed by an explicit click, not on page load, so email link scanners can't confirm it for the guest.
function ConfirmErasureForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>('/public/data/erasure/confirm', { token });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'We could not confirm this. The link may have expired.');
    }
    setLoading(false);
  };

  if (!token) {
    return (
      <AuthShell title="This link does not work" description="The confirmation link is missing or incomplete. Send a new erasure request.">
        <LinkButton href="/guest" variant="secondary" className="w-full">Go to the guest portal</LinkButton>
      </AuthShell>
    );
  }

  if (message) {
    return (
      <AuthShell title="Erasure confirmed" description={message}>
        <p className="text-sm text-muted">
          Changed your mind? You can cancel the request before that date.
        </p>
        <LinkButton href="/popia/erasure/cancel" variant="secondary" className="mt-4 w-full">Cancel the request</LinkButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Confirm data erasure"
      description="Confirming will permanently anonymise your personal information after a short grace period. You can cancel during the grace period, but not after."
    >
      <div className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Button variant="danger" loading={loading} onClick={handleConfirm} className="w-full">
          Confirm erasure
        </Button>
      </div>
    </AuthShell>
  );
}

export default function ConfirmErasurePage() {
  return (
    <Suspense fallback={null}>
      <ConfirmErasureForm />
    </Suspense>
  );
}
