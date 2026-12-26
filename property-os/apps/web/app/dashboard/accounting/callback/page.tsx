'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../../lib/auth-context';
import { api } from '../../../lib/api';

/**
 * OAuth landing page for accounting providers. The provider redirects here with `code` and `state`
 * (`<connectionId>.<nonce>`); both go to the API callback, which checks the nonce and swaps the
 * code, then we return to /dashboard/accounting with the result in the query string.
 */
function AccountingCallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { property } = useAuth();
  const [message, setMessage] = useState('Finishing the connection');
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
      done(`error=${encodeURIComponent('The accounting software did not send back a sign-in code.')}`);
      return;
    }
    if (!property) return;
    started.current = true;

    const qs = new URLSearchParams({ code, state }).toString();
    api
      .get(`/properties/${property.id}/accounting/connections/${connectionId}/callback?${qs}`)
      .then(() => done('connected=true'))
      .catch((err: unknown) => {
        setMessage('The connection failed');
        done(`error=${encodeURIComponent(err instanceof Error ? err.message : 'The connection failed')}`);
      });
  }, [params, property, router]);

  return (
    <div role="status" className="mx-auto mt-20 max-w-md text-center">
      <Loader2 className="mx-auto mb-4 animate-spin text-primary" size={32} aria-hidden />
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
