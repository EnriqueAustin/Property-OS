'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { adminApi } from './lib/admin-api';

const NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/tenants', label: 'Customers' },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<'checking' | 'ok' | 'denied'>('checking');

  useEffect(() => {
    if (!api.getToken()) {
      router.replace('/login');
      return;
    }
    adminApi
      .me()
      .then((me) => setState(me?.platform_role === 'super_admin' ? 'ok' : 'denied'))
      .catch(() => setState('denied'));
  }, [router]);

  if (state === 'checking') {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-10" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (state === 'denied') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-2xl font-semibold">This area is for the platform team</h1>
        <p className="max-w-sm text-sm text-muted">Your account does not have platform administrator access.</p>
        <Link href="/dashboard" className="min-h-11 content-center font-medium text-primary underline">
          Back to your dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-4">
          <div className="flex flex-wrap items-center gap-x-6">
            <span className="py-3 font-semibold">Property OS admin</span>
            <nav aria-label="Admin" className="flex">
              {NAV.map((item) => {
                const active = item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-11 items-center px-3 text-sm ${active ? 'border-b-2 border-primary font-medium text-primary' : 'text-muted hover:text-ink'}`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <Link href="/dashboard" className="flex min-h-11 items-center text-sm text-muted hover:text-ink">
            Back to the app
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}
