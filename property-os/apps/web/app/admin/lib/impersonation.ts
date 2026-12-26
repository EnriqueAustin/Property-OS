'use client';

import { api } from '../../lib/api';

/**
 * Impersonation session helpers.
 *
 * Tokens now live in httpOnly cookies (W-F). The access token is never
 * readable from JS, so the admin/target swap happens server-side:
 *  - POST /auth/impersonation/start {token} sets the target's access cookie and
 *    stashes the admin's own access cookie in a separate httpOnly cookie.
 *  - POST /auth/impersonation/exit restores the admin's cookie.
 * We keep only a small, non-sensitive marker in localStorage so the UI can show
 * an "impersonating" banner.
 */

const IMPERSONATING_KEY = 'pos_impersonating';

export interface ImpersonationState {
  email: string;
}

export async function startImpersonation(accessToken: string, targetEmail: string) {
  if (typeof window === 'undefined') return;
  await api.post('/auth/impersonation/start', { token: accessToken });
  try {
    localStorage.removeItem('pos_property_id');
    localStorage.setItem(IMPERSONATING_KEY, JSON.stringify({ email: targetEmail }));
  } catch {
    /* ignore */
  }
  // Mark the client session flag so the dashboard loads the impersonated user.
  api.setToken('cookie');
  window.location.href = '/dashboard';
}

export async function exitImpersonation() {
  if (typeof window === 'undefined') return;
  try {
    await api.post('/auth/impersonation/exit');
  } catch {
    /* best-effort — restore locally regardless */
  }
  try {
    localStorage.removeItem(IMPERSONATING_KEY);
    localStorage.removeItem('pos_property_id');
  } catch {
    /* ignore */
  }
  api.setToken('cookie');
  window.location.href = '/admin';
}

export function getImpersonation(): ImpersonationState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(IMPERSONATING_KEY);
    return raw ? (JSON.parse(raw) as ImpersonationState) : null;
  } catch {
    return null;
  }
}
