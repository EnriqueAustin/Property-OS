import { COMPANY } from '../../lib/company';
import Link from 'next/link';
import { Wordmark } from './brand';

const COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { href: '/features', label: 'Features' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/register', label: 'Start free trial' },
      { href: '/login', label: 'Sign in' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/legal/terms', label: 'Terms of Service' },
      { href: '/legal/privacy', label: 'Privacy Policy' },
      { href: '/legal/operator-agreement', label: 'Operator Agreement (POPIA)' },
      { href: '/legal/cookies', label: 'Cookie Policy' },
    ],
  },
  {
    title: 'Company',
    links: [{ href: '/contact', label: 'Contact' }],
  },
];

export default function MarketingFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-10 md:py-12">
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <Wordmark className="-ml-0.5" />
            <p className="mt-2 max-w-xs text-sm text-muted">
              Bookings, deposits and check-in for South African guest houses, B&amp;Bs and small lodges.
            </p>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h2 className="text-sm font-semibold">{col.title}</h2>
              <ul className="mt-2 space-y-0.5">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink md:min-h-9">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="mt-8 border-t border-border pt-5 text-xs text-muted">
          &copy; {new Date().getFullYear()} {COMPANY.name}. All rights reserved. Prices in ZAR, excl. VAT.
        </p>
      </div>
    </footer>
  );
}
