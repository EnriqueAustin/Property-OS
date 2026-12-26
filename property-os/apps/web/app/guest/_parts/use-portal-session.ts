'use client';

import { useCallback, useEffect, useState } from 'react';
import { clearGuestToken, errorMessage, guestRequest, readGuestToken, redeemAccessToken } from '../../components/guest/guest-api';
import type { PortalBooking } from './types';

/** Opens the portal from an emailed link (?token=) or from the session stored on this device. */
export function usePortalSession() {
  const [token, setToken] = useState<string | null>(null);
  const [booking, setBooking] = useState<PortalBooking | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => {
    const url = new URL(window.location.href);
    const ref = url.searchParams.get('ref');
    if (ref) setReference(ref);
    const urlToken = url.searchParams.get('token');

    const open = async (sessionToken: string) => {
      const data = await guestRequest<PortalBooking>('/public/bookings/details', { token: sessionToken });
      if (ref && ref.toUpperCase() !== data.referenceNumber.toUpperCase()) return;
      setToken(sessionToken);
      setBooking(data);
    };

    const start = async () => {
      try {
        if (urlToken) {
          url.searchParams.delete('token');
          window.history.replaceState({}, '', url.pathname + url.search);
          await open(await redeemAccessToken(urlToken));
        } else {
          const stored = readGuestToken();
          if (stored) await open(stored);
        }
      } catch (err) {
        clearGuestToken();
        setNotice(urlToken ? errorMessage(err, 'This link is invalid or has expired.') : 'Your secure session has ended. Find your booking again.');
      }
      setChecking(false);
    };
    void start();
  }, []);

  const signOut = useCallback(() => {
    clearGuestToken();
    setToken(null);
    setBooking(null);
    setNotice('');
    setReference('');
  }, []);

  return { token, booking, setBooking, checking, notice, reference, signOut };
}
