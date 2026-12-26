'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '../lib/api';
import { adminApi } from './lib/admin-api';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<'checking' | 'ok' | 'denied'>('checking');

  useEffect(() => {
    const token = api.getToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    adminApi
      .me()
      .then((me) => {
        if (me?.platform_role === 'super_admin') {
          setState('ok');
        } else {
          setState('denied');
        }
      })
      .catch(() => setState('denied'));
  }, [router]);

  if (state === 'checking') {
    return (
      <div className="h-screen flex items-center justify-center bg-bg">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (state === 'denied') {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-bg gap-4 text-center px-4">
        <h1 className="text-xl font-semibold text-danger">Access denied</h1>
        <p className="text-muted text-sm">You need platform administrator access to view this area.</p>
        <Link href="/dashboard" className="text-primary text-sm underline">
          Back to dashboard
        </Link>
      </div>
    );
  }

  const navItems = [
    { href: '/admin', label: 'Overview' },
    { href: '/admin/tenants', label: 'Tenants' },
  ];

  return (
    <div className="min-h-screen bg-bg">
      <header className="border-b border-border bg-surface">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <span className="font-bold text-primary">PropertyOS Admin</span>
            <nav className="flex items-center gap-4">
              {navItems.map((item) => {
                const active =
                  item.href === '/admin'
                    ? pathname === '/admin'
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`text-sm ${active ? 'text-primary font-medium' : 'text-muted hover:text-primary'}`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <Link href="/dashboard" className="text-sm text-muted hover:text-primary">
            Exit to app
          </Link>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}
