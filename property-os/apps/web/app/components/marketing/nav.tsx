'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { api } from '../../lib/api';
import { LinkButton, cx } from '../ui';
import { Wordmark } from './brand';

const LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/contact', label: 'Contact' },
];

const linkClass = 'inline-flex min-h-11 items-center rounded-md px-3 text-sm text-muted hover:text-ink';

export default function MarketingNav() {
  const [hasToken, setHasToken] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setHasToken(!!api.getToken());
    } catch {
      setHasToken(false);
    }
  }, []);

  const actions = hasToken ? (
    <LinkButton href="/dashboard" size="sm" onClick={() => setOpen(false)}>Open dashboard</LinkButton>
  ) : (
    <>
      <LinkButton href="/login" variant="quiet" size="sm" onClick={() => setOpen(false)}>Sign in</LinkButton>
      <LinkButton href="/register" size="sm" onClick={() => setOpen(false)}>Start free trial</LinkButton>
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Wordmark />

        <div className="hidden items-center md:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={linkClass}>{l.label}</Link>
          ))}
        </div>

        <div className="hidden items-center gap-2 md:flex">{actions}</div>

        <button
          type="button"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="-mr-2 inline-flex size-11 items-center justify-center rounded-md text-ink hover:bg-sunken md:hidden"
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </nav>

      <div className={cx('border-t border-border bg-bg px-4 pb-4 pt-2 md:hidden', !open && 'hidden')}>
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className={cx(linkClass, 'w-full')}>{l.label}</Link>
        ))}
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 [&>a]:w-full">{actions}</div>
      </div>
    </header>
  );
}
