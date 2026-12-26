import type { Metadata } from 'next';
import { Hanken_Grotesk } from 'next/font/google';
import './globals.css';
import { AuthProvider } from './lib/auth-context';
import { ThemeProvider } from './lib/theme-context';
import CookieNotice from './components/marketing/cookie-notice';
import PwaRegister from './components/pwa-register';

const hanken = Hanken_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--font-hanken', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://propertyos.co.za'),
  title: {
    default: 'Property OS — Booking engine & PMS for SA guesthouses',
    template: '%s · Property OS',
  },
  description:
    'Property OS is a South African booking engine and property management system for guesthouses, B&Bs and lodges — commission-free direct bookings in ZAR with PayFast, EFT and SnapScan, channel iCal sync, and POPIA compliance.',
  applicationName: 'Property OS',
  openGraph: {
    type: 'website',
    siteName: 'Property OS',
    locale: 'en_ZA',
    title: 'Property OS — Booking engine & PMS for SA guesthouses',
    description:
      'Commission-free direct bookings in ZAR with PayFast, EFT and SnapScan, channel iCal sync and POPIA compliance — built for South African hospitality.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Property OS — Booking engine & PMS for SA guesthouses',
    description:
      'Commission-free direct bookings in ZAR, channel iCal sync and POPIA compliance for South African guesthouses, B&Bs and lodges.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const themeScript = `
    (() => {
      try {
        const theme = localStorage.getItem('propertyos-theme') || 'system';
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
        document.documentElement.classList.toggle('dark', isDark);
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      } catch {}
    })();
  `;

  return (
    <html lang="en-ZA" className={hanken.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans bg-bg text-ink antialiased">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
          <CookieNotice />
          <PwaRegister />
        </ThemeProvider>
      </body>
    </html>
  );
}
