'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { api } from '../../lib/api';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const CHALLENGE_KEY = 'pos_2fa_challenge';

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const code = searchParams.get('code');

    if (!code) {
      router.replace('/login');
      return;
    }

    // Exchange the one-time code for session cookies via POST (tokens never
    // touch the URL or localStorage — the API sets httpOnly cookies).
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
          // Hand the challenge to the login page's 2FA step.
          try { sessionStorage.setItem(CHALLENGE_KEY, data.challengeToken); } catch { /* ignore */ }
          window.location.href = '/login';
          return;
        }
        // Cookies are set; mark the client session flag and continue.
        api.setToken('cookie');
        window.location.href = '/dashboard';
      })
      .catch(() => router.replace('/login'));
  }, [searchParams, router]);

  return (
    <div className="text-center">
      <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-4" />
      <p className="text-sm text-muted">Signing you in...</p>
    </div>
  );
}

export default function LoginCallbackPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg">
      <Suspense fallback={
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-sm text-muted">Loading...</p>
        </div>
      }>
        <CallbackHandler />
      </Suspense>
    </div>
  );
}
