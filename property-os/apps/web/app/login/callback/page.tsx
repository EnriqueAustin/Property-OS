'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { api } from '../../lib/api';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const CHALLENGE_KEY = 'pos_2fa_challenge';

function Waiting({ text }: { text: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <p role="status" className="flex items-center gap-2 text-sm text-muted">
        <Loader2 size={18} className="animate-spin text-primary" aria-hidden /> {text}
      </p>
    </main>
  );
}

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const code = searchParams.get('code');
    if (!code) {
      router.replace('/login?error=google');
      return;
    }

    // The one-time code is exchanged by POST so tokens never touch the URL or localStorage.
    fetch(`${API_URL}/auth/google/exchange`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'propertyos' },
      body: JSON.stringify({ code }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('exchange_failed');
        const json = await res.json();
        const data = json?.data || json;
        if (data?.twoFactorRequired && data.challengeToken) {
          try { sessionStorage.setItem(CHALLENGE_KEY, data.challengeToken); } catch { /* the user signs in again */ }
          window.location.href = '/login';
          return;
        }
        api.setToken('cookie');
        window.location.href = '/dashboard';
      })
      .catch(() => router.replace('/login?error=google'));
  }, [searchParams, router]);

  return <Waiting text="Signing you in" />;
}

export default function LoginCallbackPage() {
  return (
    <Suspense fallback={<Waiting text="Loading" />}>
      <CallbackHandler />
    </Suspense>
  );
}
