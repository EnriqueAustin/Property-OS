'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const STORAGE_KEY = 'pos_cookie_notice_dismissed';

export default function CookieNotice() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) !== '1') setVisible(true);
    } catch {
      // Private mode / storage blocked — don't nag.
      setVisible(false);
    }
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* best effort */
    }
    setVisible(false);
  };

  const inApp = /^\/(dashboard|admin|setup)/.test(pathname ?? '');
  if (!visible || inApp) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4 print:hidden">
      <div className="max-w-3xl mx-auto bg-surface border border-border rounded-lg shadow-lg p-3 flex items-center gap-3">
        <p className="text-sm text-muted flex-1">
          We only use cookies that keep the site working. No advertising or tracking.{' '}
          <Link href="/legal/cookies" className="text-primary font-medium hover:underline">
            Read the cookie policy
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 min-h-11 px-4 rounded-md bg-primary text-on-primary text-sm font-medium hover:bg-primary-dark transition"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
