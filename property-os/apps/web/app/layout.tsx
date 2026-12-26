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
    default: 'Property OS — Bookings and deposits for South African guest houses',
    template: '%s · Property OS',
  },
  description:
    'Answer enquiries with a quote, take the deposit in rand, and have the booking ready for check-in. For South African guest houses, B&Bs and small lodges.',
  applicationName: 'Property OS',
  openGraph: {
    type: 'website',
    siteName: 'Property OS',
    locale: 'en_ZA',
    title: 'Property OS — Bookings and deposits for South African guest houses',
    description:
      'Answer enquiries with a quote, take the deposit in rand, and have the booking ready for check-in. For South African guest houses, B&Bs and small lodges.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Property OS — Bookings and deposits for South African guest houses',
    description:
      'Answer enquiries with a quote, take the deposit in rand, and have the booking ready for check-in. For South African guest houses, B&Bs and small lodges.',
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
