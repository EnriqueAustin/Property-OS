import type { Metadata } from 'next';
import { LinkButton } from '../../components/ui';

export const metadata: Metadata = {
  title: 'Features',
  description:
    'Enquiries and quotes, a booking page with deposits in rand, a calendar, front desk and housekeeping, calendar links to other sites and POPIA tools for South African guest houses, B&Bs and small lodges.',
  alternates: { canonical: '/features' },
};

interface Group {
  title: string;
  body: string;
  points: string[];
}

const GROUPS: Group[] = [
  {
    title: 'Enquiries and quotes',
    body: 'Keep every enquiry in one list, whether it came by phone, WhatsApp, email or the front door, and turn it into a quote without retyping.',
    points: [
      'Enquiries from your website, WhatsApp, email, phone and walk-ins',
      'A price from your own rates, and a deposit from your settings',
      'A quote message that opens in WhatsApp, ready for you to send',
      'The quote says how long it is open and that the room is not held until the guest books',
    ],
  },
  {
    title: 'Your booking page and deposits',
    body: 'Guests book from a link of your own and pay in rand. You choose how much is paid up front.',
    points: [
      'Live availability and prices for your rooms',
      'Deposit percentage and cancellation policy of your choosing',
      'Card and instant EFT through your PayFast account',
      'Bank transfer with your bank details, and a room held for the hours you set',
      'SnapScan through PayFast, where it is switched on',
      'Booking pages can be shown inside your own website',
    ],
  },
  {
    title: 'Calendar and front desk',
    body: 'See today first: who arrives, who leaves, who is in the house and who still owes money.',
    points: [
      'Availability calendar for every room',
      'Check-in and check-out, with the balance in view',
      'Invoices and refunds recorded against payments',
      'Bookings guests started but did not finish',
    ],
  },
  {
    title: 'Housekeeping',
    body: 'Cleaners see which rooms to turn over and mark them ready from their own phones.',
    points: ['Room status board', 'Staff roles, so housekeeping sees only what it needs'],
  },
  {
    title: 'Rates and extras',
    body: 'Set your prices once and change them for the seasons.',
    points: ['Base prices per room type', 'Rate plans', 'Extras such as breakfast', 'Promo codes you create'],
  },
  {
    title: 'Calendar links to other sites',
    body: 'Share your calendar with Booking.com and Airbnb and read theirs, using iCal calendar links.',
    points: [
      'Paste a calendar link in, and copy yours out',
      'Links are read about every five minutes, not instantly',
      'Guest details and prices do not come across; only the dates',
    ],
  },
  {
    title: 'Guests and POPIA',
    body: 'Keep guest records tidy, and be able to answer when a guest asks what you hold.',
    points: [
      'Guest consent is recorded',
      'Export or erase a guest’s data on request',
      'An operator agreement (draft, for your attorney to review)',
      'A log of who changed what',
      'Tourism levy settings',
    ],
  },
  {
    title: 'Team, reports and accounting',
    body: 'Run the property with the people who help you, and see how it is doing.',
    points: [
      'Invite staff and choose what each person can do',
      'Occupancy, payments and where bookings came from',
      'Export your data',
      'Accounting sync with Xero, QuickBooks, Sage, FreshBooks or Zoho, using your own account with them',
    ],
  },
];

const NOT_YET = [
  'A direct connection to Booking.com or Airbnb. Today it is calendar links only.',
  'Messages sent automatically on WhatsApp. Quotes open in WhatsApp for you to send yourself.',
];

export default function FeaturesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <header className="max-w-2xl">
        <h1 className="text-4xl font-semibold">What Property OS does</h1>
        <p className="mt-4 text-lg text-muted">
          Built around one job: getting an enquiry to a paid deposit and a checked-in guest. Everything else is here
          to support that.
        </p>
      </header>

      <div className="mt-10 divide-y divide-border border-y border-border">
        {GROUPS.map((g) => (
          <section key={g.title} className="grid gap-4 py-8 md:grid-cols-[1fr_1.4fr] md:gap-12">
            <div>
              <h2 className="text-xl font-semibold">{g.title}</h2>
              <p className="mt-2 text-muted">{g.body}</p>
            </div>
            <ul className="space-y-2.5">
              {g.points.map((p) => (
                <li key={p} className="flex gap-3 text-sm leading-relaxed">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                  {p}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="mt-10 rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Not built yet</h2>
        <p className="mt-1 text-sm text-muted">So you are not surprised later.</p>
        <ul className="mt-4 space-y-2 text-sm">
          {NOT_YET.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <div className="mt-10">
        <LinkButton href="/register?plan=professional">Start your 14-day free trial</LinkButton>
        <p className="mt-3 text-sm text-muted">No card needed.</p>
      </div>
    </div>
  );
}
