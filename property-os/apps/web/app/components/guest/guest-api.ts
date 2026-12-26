const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

/** Shared by the booking, pay, portal and quote pages so a session opened on one works on the others. */
const GUEST_TOKEN_KEY = 'pos_guest_token';

export class GuestApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'GuestApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  token?: string | null;
}

export async function guestRequest<T>(path: string, { method = 'GET', body, token }: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GuestApiError("We can't reach the server. Check your connection and try again.", 0);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 429) {
      throw new GuestApiError('Too many attempts in a short time. Please wait a minute and try again.', 429);
    }
    const details: unknown = json?.error?.details;
    const message =
      Array.isArray(details) && details.length > 0
        ? details.join(' ')
        : json?.error?.message || json?.message || 'Something went wrong. Please try again.';
    throw new GuestApiError(String(message), res.status);
  }
  return (json && typeof json === 'object' && 'success' in json ? json.data : json) as T;
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function readGuestToken(): string | null {
  try {
    return sessionStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveGuestToken(token: string) {
  try {
    sessionStorage.setItem(GUEST_TOKEN_KEY, token);
  } catch {
    /* private mode: the session lasts for this page only */
  }
}

export function clearGuestToken() {
  try {
    sessionStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    /* nothing stored */
  }
}

/** Exchanges the one-time token from an emailed link for a session and stores it. */
export async function redeemAccessToken(rawToken: string): Promise<string> {
  const data = await guestRequest<{ token: string }>('/public/bookings/access-link/redeem', {
    method: 'POST',
    body: { token: rawToken },
  });
  saveGuestToken(data.token);
  return data.token;
}

export function requestAccessLink(referenceNumber: string, email: string) {
  return guestRequest<{ message: string }>('/public/bookings/access-link', {
    method: 'POST',
    body: { referenceNumber, email },
  });
}
