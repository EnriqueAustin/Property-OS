'use client';

import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { exitImpersonation, getImpersonation } from '../lib/impersonation';

/** Reads the shared impersonation flag, so it is mounted in the dashboard layout the impersonated session renders. */
export function ImpersonationBanner() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    setEmail(getImpersonation()?.email ?? null);
  }, []);

  if (!email) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[100] bg-attention text-on-attention">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm">
        <span className="font-medium">You are signed in as {email}. Everything you do is logged.</span>
        <Button size="sm" variant="secondary" onClick={() => exitImpersonation()}>
          Stop and go back
        </Button>
      </div>
    </div>
  );
}
