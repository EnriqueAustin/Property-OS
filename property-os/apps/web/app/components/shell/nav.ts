import { BedDouble, CalendarDays, ClipboardList, MessageSquareText, Settings, Sparkles, Sun, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavPage {
  href: string;
  label: string;
}

export interface NavPlace extends NavPage {
  icon: LucideIcon;
  /** Shown as tabs at the top of every page in this place. The first is usually `href` itself. */
  pages?: NavPage[];
}

export const PLACES: NavPlace[] = [
  { href: '/dashboard', label: 'Today', icon: Sun },
  { href: '/dashboard/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/dashboard/enquiries', label: 'Enquiries', icon: MessageSquareText },
  {
    href: '/dashboard/bookings',
    label: 'Bookings',
    icon: ClipboardList,
    pages: [
      { href: '/dashboard/bookings', label: 'Bookings' },
      { href: '/dashboard/frontdesk', label: 'Front desk' },
      { href: '/dashboard/guests', label: 'Guests' },
      { href: '/dashboard/reviews', label: 'Reviews' },
      { href: '/dashboard/abandoned-bookings', label: 'Unfinished' },
    ],
  },
  { href: '/dashboard/housekeeping', label: 'Housekeeping', icon: Sparkles },
  {
    href: '/dashboard/payments',
    label: 'Money',
    icon: Wallet,
    pages: [
      { href: '/dashboard/payments', label: 'Payments' },
      { href: '/dashboard/invoices', label: 'Invoices' },
      { href: '/dashboard/refunds', label: 'Refunds' },
      { href: '/dashboard/financial', label: 'Summary' },
      { href: '/dashboard/reports', label: 'Reports' },
      { href: '/dashboard/tourism-levy', label: 'Tourism levy' },
      { href: '/dashboard/accounting', label: 'Accounting' },
    ],
  },
  {
    href: '/dashboard/rooms',
    label: 'Rooms & rates',
    icon: BedDouble,
    pages: [
      { href: '/dashboard/rooms', label: 'Rooms' },
      { href: '/dashboard/availability', label: 'Availability' },
      { href: '/dashboard/rate-plans', label: 'Rate plans' },
      { href: '/dashboard/pricing', label: 'Pricing rules' },
      { href: '/dashboard/packages', label: 'Extras' },
      { href: '/dashboard/promo-codes', label: 'Promo codes' },
      { href: '/dashboard/channels', label: 'Channels' },
      { href: '/dashboard/channels/channex', label: 'Channel manager' },
      { href: '/dashboard/rate-parity', label: 'Rate check' },
    ],
  },
  {
    href: '/dashboard/settings',
    label: 'Settings',
    icon: Settings,
    pages: [
      { href: '/dashboard/settings', label: 'Property' },
      { href: '/dashboard/staff', label: 'Staff' },
      { href: '/dashboard/notifications', label: 'Messages' },
      { href: '/dashboard/alerts', label: 'Alerts' },
      { href: '/dashboard/privacy', label: 'Privacy' },
      { href: '/dashboard/security', label: 'Sign-in' },
      { href: '/dashboard/billing', label: 'Billing' },
      { href: '/dashboard/data-export', label: 'Export' },
      { href: '/dashboard/audit-log', label: 'Activity log' },
      { href: '/dashboard/portfolio', label: 'All properties' },
    ],
  },
];

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** The deepest matching page wins, so `/channels/channex` isn't mistaken for `/channels`. */
export function currentPage(pathname: string): { place?: NavPlace; page?: NavPage } {
  let best: { place?: NavPlace; page?: NavPage } = {};
  for (const place of PLACES) {
    for (const page of place.pages ?? [place]) {
      const hit = page.href === '/dashboard' ? pathname === page.href : within(pathname, page.href);
      if (hit && page.href.length > (best.page?.href.length ?? 0)) best = { place, page };
    }
  }
  return best;
}
