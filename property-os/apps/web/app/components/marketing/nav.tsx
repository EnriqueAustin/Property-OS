'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { api } from '../../lib/api';

const LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/contact', label: 'Contact' },
];

export default function MarketingNav() {
  const [hasToken, setHasToken] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Read-only auth check so logged-in visitors can jump to the dashboard.
    try {
      setHasToken(!!api.getToken());
    } catch {
      setHasToken(false);
    }
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur border-b border-border">
      <nav className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-bold text-primary text-lg">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white text-sm">P</span>
          Property OS
        </Link>

        <div className="hidden md:flex items-center gap-8">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm text-slate-600 hover:text-primary transition">
              {l.label}
            </Link>
          ))}
        </div>

        <div className="hidden md:flex items-center gap-3">
          {hasToken ? (
            <Link href="/dashboard" className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary-dark transition">
              Go to dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-primary transition">
                Sign in
              </Link>
              <Link href="/register" className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary-dark transition">
                Start free trial
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          aria-label="Toggle menu"
          onClick={() => setOpen((v) => !v)}
          className="md:hidden p-2 -mr-2 text-slate-600"
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </nav>

      {open && (
        <div className="md:hidden border-t border-border bg-white px-4 py-4 space-y-3">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="block text-sm text-slate-700 hover:text-primary">
              {l.label}
            </Link>
          ))}
          <div className="pt-3 border-t border-border flex flex-col gap-2">
            {hasToken ? (
              <Link href="/dashboard" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium text-center">
                Go to dashboard
              </Link>
            ) : (
              <>
                <Link href="/login" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-center">
                  Sign in
                </Link>
                <Link href="/register" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium text-center">
                  Start free trial
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
