'use client';

import { useEffect } from 'react';

/**
 * Registers the PropertyOS service worker (public/sw.js) for offline support
 * on the front-desk / housekeeping PWA. Renders nothing.
 *
 * Mount once near the root (e.g. in app/layout.tsx inside <body>). Registration
 * is skipped automatically when the browser has no service-worker support.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        // Non-fatal: the app still works online without the SW.
        console.warn('Service worker registration failed', err);
      });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register);
      return () => window.removeEventListener('load', register);
    }
  }, []);

  return null;
}
