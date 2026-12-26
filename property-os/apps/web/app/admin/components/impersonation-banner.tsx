'use client';

import { useEffect, useState } from 'react';
import { exitImpersonation, getImpersonation } from '../lib/impersonation';

/**
 * Fixed banner shown while a super-admin is impersonating a tenant.
 *
 * MOUNTING: this reads the shared `pos_impersonating` localStorage flag, so it
 * must be mounted high in the authenticated tree that the impersonated session
 * actually renders — i.e. app/dashboard/layout.tsx (W-?/dashboard owner), just
 * inside the returned <div>. It renders nothing when not impersonating, so it
 * is safe to mount unconditionally. See the worker report.
 */
export function ImpersonationBanner() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    setEmail(getImpersonation()?.email ?? null);
  }, []);

  if (!email) return null;

  return (
    <div className="fixed top-0 inset-x-0 z-[100] bg-warning text-black">
      <div className="max-w-5xl mx-auto px-4 py-2 flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">
          Impersonating {email} — actions are logged
        </span>
        <button
          onClick={() => exitImpersonation()}
          className="px-3 py-1 rounded-md bg-black/80 text-white hover:bg-black text-xs font-medium"
        >
          Exit impersonation
        </button>
      </div>
    </div>
  );
}
