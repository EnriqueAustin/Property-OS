import Link from 'next/link';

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
    links: [
      { href: '/contact', label: 'Contact' },
    ],
  },
];

export default function MarketingFooter() {
  return (
    <footer className="border-t border-border bg-white">
      <div className="max-w-6xl mx-auto px-4 py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
          <div className="col-span-2 md:col-span-1">
            <div className="flex items-center gap-2 font-bold text-primary text-lg">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white text-sm">P</span>
              Property OS
            </div>
            <p className="text-sm text-muted mt-3 max-w-xs">
              The booking engine and property management system built for South African guesthouses, B&amp;Bs and lodges.
            </p>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">{col.title}</h3>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-sm text-slate-600 hover:text-primary transition">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 pt-6 border-t border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-xs text-muted">
            &copy; {new Date().getFullYear()} [Company Name] (Pty) Ltd. All rights reserved. Prices in ZAR, excl. VAT.
          </p>
          <p className="text-xs text-muted">
            POPIA-ready &middot; Hosted in South Africa &middot; Made for SA hospitality
          </p>
        </div>
      </div>
    </footer>
  );
}
