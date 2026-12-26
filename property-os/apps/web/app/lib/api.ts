const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

// Custom header required by the API's CSRF guard on cookie-authenticated,
// state-changing requests. Simple cross-site forms cannot set custom headers.
const CSRF_HEADER = 'X-Requested-With';
const CSRF_VALUE = 'propertyos';
// Non-sensitive flag so the UI knows a session likely exists across reloads.
// The real tokens live in httpOnly cookies the browser attaches automatically.
const AUTHED_FLAG = 'pos_authed';

class ApiClient {
  private authed = false;
  private refreshPromise: Promise<void> | null = null;

  constructor() {
    this.migrateLegacyStorage();
  }

  /** One-time migration: tokens used to live in localStorage (XSS-readable). */
  private migrateLegacyStorage() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem('pos_token');
      localStorage.removeItem('pos_refresh_token');
      localStorage.removeItem('pos_admin_token');
      localStorage.removeItem('pos_admin_refresh_token');
    } catch {
      /* ignore */
    }
  }

  /**
   * Tokens are httpOnly cookies now, so there is nothing readable to store.
   * We keep a lightweight "authenticated" flag for UI (marketing nav, guards).
   */
  setToken(token: string | null) {
    this.authed = !!token;
    if (typeof window === 'undefined') return;
    try {
      if (token) localStorage.setItem(AUTHED_FLAG, '1');
      else localStorage.removeItem(AUTHED_FLAG);
    } catch {
      /* ignore */
    }
  }

  /** Returns an opaque truthy sentinel when a session is believed to exist. */
  getToken(): string | null {
    if (this.authed) return 'cookie';
    if (typeof window !== 'undefined') {
      try {
        if (localStorage.getItem(AUTHED_FLAG) === '1') {
          this.authed = true;
          return 'cookie';
        }
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  async logout(): Promise<void> {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', [CSRF_HEADER]: CSRF_VALUE },
      });
    } catch {
      /* best-effort — clear locally regardless */
    }
    this.setToken(null);
  }

  private async tryRefresh(): Promise<boolean> {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', [CSRF_HEADER]: CSRF_VALUE },
      });
      if (!res.ok) return false;
      this.setToken('cookie');
      return true;
    } catch {
      return false;
    }
  }

  private handleExpired() {
    this.setToken(null);
    if (typeof window !== 'undefined') {
      const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `/login?expired=1&returnTo=${returnTo}`;
    }
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      [CSRF_HEADER]: CSRF_VALUE,
      ...((options.headers as Record<string, string>) || {}),
    };

    const doFetch = () => fetch(`${API_URL}${path}`, { ...options, credentials: 'include', headers });

    let res = await doFetch();

    if (res.status === 401) {
      if (!this.refreshPromise) {
        this.refreshPromise = this.tryRefresh().then((ok) => {
          this.refreshPromise = null;
          if (!ok) throw new Error('refresh_failed');
        });
      }
      try {
        await this.refreshPromise;
        res = await doFetch();
      } catch {
        this.handleExpired();
        throw new Error('Session expired — please sign in again');
      }
      if (res.status === 401) {
        this.handleExpired();
        throw new Error('Session expired — please sign in again');
      }
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const details = body.error?.details;
      const msg = details && Array.isArray(details) ? details.join(', ') : (body.error?.message || body.message || `Request failed: ${res.status}`);
      throw new Error(msg);
    }

    if (res.status === 204) return undefined as T;
    const json = await res.json();
    if (json && typeof json === 'object' && 'success' in json) {
      if ('meta' in json) return { data: json.data, meta: json.meta } as T;
      return json.data as T;
    }
    return json;
  }

  get<T>(path: string) {
    return this.request<T>(path);
  }

  post<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
  }

  patch<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined });
  }

  put<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined });
  }

  delete<T>(path: string) {
    return this.request<T>(path, { method: 'DELETE' });
  }
}

export const api = new ApiClient();
