'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../../lib/auth-context';
import { api } from '../../../lib/api';

/**
 * OAuth landing page for accounting providers (Xero, Sage, ...).
 *
 * The provider redirects the browser here with `code` and `state`. The state
 * is `<connectionId>.<nonce>`; we forward both to the API callback route
 * (which verifies the nonce and exchanges the code) and then return to
 * /dashboard/accounting with a status message.
 */
function AccountingCallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { property } = useAuth();
  const [message, setMessage] = useState('Finishing connection…');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;

    const code = params.get('code');
    const state = params.get('state') || '';
    const providerError = params.get('error_description') || params.get('error');
    const done = (query: string) => router.replace(`/dashboard/accounting?${query}`);

    if (providerError) {
      started.current = true;
      done(`error=${encodeURIComponent(providerError)}`);
      return;
    }
    const connectionId = state.split('.')[0];
    if (!code || !connectionId) {
      started.current = true;
      done(`error=${encodeURIComponent('Missing authorisation code from provider')}`);
      return;
    }
    // Wait for the auth context to load the active property.
    if (!property) return;
    started.current = true;

    const qs = new URLSearchParams({ code, state }).toString();
    api
      .get(`/properties/${property.id}/accounting/connections/${connectionId}/callback?${qs}`)
      .then(() => done('connected=true'))
      .catch((err: any) => {
        setMessage('Connection failed');
        done(`error=${encodeURIComponent(err?.message || 'Connection failed')}`);
      });
  }, [params, property, router]);

  return (
    <div className="max-w-md mx-auto mt-20 text-center">
      <Loader2 className="mx-auto mb-4 animate-spin text-primary" size={32} />
      <p className="text-sm text-muted">{message}</p>
    </div>
  );
}

export default function AccountingCallbackPage() {
  return (
    <Suspense fallback={null}>
      <AccountingCallbackInner />
    </Suspense>
  );
}
