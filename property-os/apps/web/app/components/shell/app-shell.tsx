'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, Menu, Plus } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { requiredPermissionFor } from '../../lib/route-permissions';
import { ThemeToggle } from '../theme-toggle';
import { Dialog, LinkButton, cx } from '../ui';
import { PLACES, currentPage } from './nav';
import type { NavPage, NavPlace } from './nav';

const PHONE_TABS = 4;

function useNav() {
  const pathname = usePathname() ?? '';
  const { can, permissionsLoading, properties } = useAuth();
  const allowed = (p: NavPage) => {
    if (permissionsLoading) return false;
    if (p.href === '/dashboard/portfolio' && properties.length < 2) return false;
    const needed = requiredPermissionFor(p.href);
    return !needed || can(needed);
  };
  const places = PLACES.flatMap((place): NavPlace[] => {
    if (!place.pages) return allowed(place) ? [place] : [];
    const pages = place.pages.filter(allowed);
    return pages.length ? [{ ...place, href: pages[0]!.href, pages }] : [];
  });
  const { place, page } = currentPage(pathname);
  return { places, page, current: places.find((p) => p.label === place?.label), canBook: !permissionsLoading && can('bookings:manage') };
}

function PropertyName() {
  const { property, properties, selectProperty } = useAuth();
  if (properties.length < 2) return <p className="truncate font-semibold">{property?.name}</p>;
  return (
    <select
      aria-label="Property"
      value={property?.id ?? ''}
      onChange={(e) => {
        const next = properties.find((p) => p.id === e.target.value);
        if (next) selectProperty(next);
      }}
      className="h-11 w-full truncate rounded-md border border-control bg-surface px-2 text-sm font-semibold"
    >
      {properties.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  );
}

function Account() {
  const { user, logout } = useAuth();
  return (
    <div className="space-y-3">
      <ThemeToggle />
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{user?.firstName} {user?.lastName}</p>
          <p className="truncate text-xs text-muted">{user?.email}</p>
        </div>
        <button type="button" onClick={logout} aria-label="Sign out" title="Sign out" className="grid size-11 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink">
          <LogOut size={18} aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { places, page, current, canBook } = useNav();
  const [more, setMore] = useState(false);
  const tabs = places.slice(0, PHONE_TABS);
  const rest = places.slice(PHONE_TABS);
  const inRest = !!current && rest.includes(current);

  const activeTab = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const li = activeTab.current;
    const strip = li?.closest('nav');
    if (li && strip) strip.scrollLeft = li.offsetLeft - (strip.clientWidth - li.offsetWidth) / 2;
  }, [page?.href, current?.pages?.length]);

  return (
    <div className="min-h-dvh bg-bg">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-border bg-surface lg:flex print:hidden">
        <div className="space-y-3 px-4 pb-3 pt-5">
          <PropertyName />
          {canBook && (
            <LinkButton href="/dashboard/bookings?new=1" icon={<Plus size={18} aria-hidden />} className="w-full">
              New booking
            </LinkButton>
          )}
        </div>
        <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
          {places.map((p) => {
            const active = p === current;
            return (
              <Link
                key={p.label}
                href={p.href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
                  active ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-sunken',
                )}
              >
                <p.icon size={19} aria-hidden className={active ? undefined : 'text-muted'} />
                {p.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-border p-4"><Account /></div>
      </aside>

      <main id="content" className="px-4 pb-24 pt-5 md:px-8 md:pt-7 lg:ml-56 lg:pb-10">
        <div className="mx-auto max-w-7xl">
          {current?.pages && current.pages.length > 1 && (
            <nav aria-label={current.label} className="relative -mx-4 mb-6 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] md:mx-0 md:px-0 print:hidden">
              <ul className="flex gap-1">
                {current.pages.map((t) => {
                  const active = t.href === page?.href;
                  return (
                    <li key={t.href} ref={active ? activeTab : undefined}>
                      <Link
                        href={t.href}
                        aria-current={active ? 'page' : undefined}
                        className={cx(
                          'flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium',
                          active ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink',
                        )}
                      >
                        {t.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          )}
          {children}
        </div>
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        <ul className="flex">
          {tabs.map((p) => {
            const active = p === current;
            return (
              <li key={p.label} className="flex-1">
                <Link href={p.href} aria-current={active ? 'page' : undefined} className={cx('flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium', active ? 'text-primary' : 'text-muted')}>
                  <p.icon size={22} aria-hidden />
                  {p.label}
                </Link>
              </li>
            );
          })}
          <li className="flex-1">
            <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={cx('flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-xs font-medium', inRest ? 'text-primary' : 'text-muted')}>
              <Menu size={22} aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <div className="space-y-5">
          <PropertyName />
          {canBook && (
            <LinkButton href="/dashboard/bookings?new=1" onClick={() => setMore(false)} icon={<Plus size={18} aria-hidden />} className="w-full">
              New booking
            </LinkButton>
          )}
          <ul className="-mx-2">
            {rest.map((p) => (
              <li key={p.label}>
                <Link href={p.href} onClick={() => setMore(false)} className={cx('flex min-h-12 items-center gap-3 rounded-md px-3 font-medium', p === current ? 'bg-primary-soft text-primary' : 'active:bg-sunken')}>
                  <p.icon size={20} aria-hidden />
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-border pt-4"><Account /></div>
        </div>
      </Dialog>
    </div>
  );
}
