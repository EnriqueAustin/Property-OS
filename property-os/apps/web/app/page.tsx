import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { LinkButton } from './components/ui';
import MarketingNav from './components/marketing/nav';
import MarketingFooter from './components/marketing/footer';
import QuoteExample from './components/marketing/quote-example';
import Faq, { type FaqItem } from './components/marketing/faq';
import { PLANS } from './components/marketing/plans';

export const metadata: Metadata = {
  title: 'Enquiry to paid deposit for South African guest houses',
  description:
    'Property OS is a booking system for South African guest houses, B&Bs and small lodges. Answer an enquiry with a quote, take the deposit in rand by card, instant EFT or bank transfer, and have the booking ready for check-in.',
  alternates: { canonical: '/' },
};

const STEPS = [
  {
    title: 'Log the enquiry',
    body: 'A phone call, a WhatsApp, an email or someone at the door. Write it down once: dates, guests and the room type they want.',
  },
  {
    title: 'Send the quote',
    body: 'The price comes from your rates and the deposit from your settings. The message is written for you and opens in WhatsApp, ready for you to send.',
  },
  {
    title: 'Take the deposit',
    body: 'The guest opens the link in the quote and pays by card or instant EFT through your PayFast account, or by bank transfer to your account.',
  },
  {
    title: 'Check them in',
    body: 'The booking, the amount paid and the balance are already there. Check in on the day and take the rest.',
  },
];

const INCLUDED = [
  ['A booking page of your own', 'A link you can put on your website, Facebook page or WhatsApp status. Guests see your rooms and live availability, and book in rand.'],
  ['Calendar and front desk', 'Arrivals, departures and who is in the house today. Move a booking, change a room, record a payment.'],
  ['Housekeeping', 'Which rooms need cleaning and which are ready, on the phone your cleaner already has.'],
  ['Rates, extras and promo codes', 'Seasonal rates, breakfast and other extras, and codes you hand out yourself.'],
  ['Calendar links to other sites', 'Paste a Booking.com or Airbnb calendar link in, and give them yours. The links are read about every five minutes.'],
  ['Guest data and POPIA', 'Consent is recorded, and guests can ask for their data to be exported or erased. Have your own attorney review the legal documents.'],
  ['Staff with their own logins', 'Give the front desk and housekeeping only what they need to see.'],
  ['Invoices and reports', 'Invoices for guests, and occupancy and payment reports for you.'],
];

const FAQS: FaqItem[] = [
  {
    q: 'Do I have to leave my current system?',
    a: 'No. You can use Property OS for direct bookings and keep what you have. If your current system gives you a calendar link (iCal), add it here and give it yours, so both calendars stay in step. The links are read about every five minutes, so a booking made at the same moment on both can still clash.',
  },
  {
    q: 'How do guests pay?',
    a: 'By card or instant EFT through PayFast, which needs your own PayFast merchant account, or by bank transfer to your account. For bank transfers the room is held for the number of hours you choose. PayFast and the banks charge their own fees; Property OS does not add a booking commission.',
  },
  {
    q: 'Is it POPIA compliant?',
    a: 'The system records guest consent and lets you export or erase a guest’s data. We provide an operator agreement so that your property stays the responsible party and we act as operator. The legal documents are drafts: have them reviewed by your attorney before you rely on them.',
  },
  {
    q: 'What does the free trial include?',
    a: 'Fourteen days with the Professional limits, and no card needed. You can take real bookings during the trial.',
  },
  {
    q: 'Does it connect to Booking.com and Airbnb?',
    a: 'Through calendar links (iCal) only. That keeps your availability close to in step, but it does not pull in guest details or prices. A direct connection is not built yet.',
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-bg">
      <MarketingNav />

      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-14 lg:py-20">
          <div>
            <h1 className="max-w-xl text-4xl font-semibold leading-[1.1] sm:text-5xl">
              From enquiry to paid deposit, without retyping
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Property OS is the booking system for guest houses, B&amp;Bs and small lodges in South Africa.
              Answer an enquiry with a quote, take the deposit in rand, and the booking is ready for check-in.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <LinkButton href="/register?plan=professional">Start your 14-day free trial</LinkButton>
              <LinkButton href="#how-it-works" variant="secondary">See how it works</LinkButton>
            </div>
            <p className="mt-3 text-sm text-muted">No card needed. From R299 a month after the trial.</p>
          </div>

          <QuoteExample />
        </section>

        <section id="how-it-works" className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
            <h2 className="max-w-xl text-3xl font-semibold">One job, done properly: the enquiry that becomes a stay</h2>
            <ol className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="border-t-2 border-primary pt-4">
                  <p className="text-sm text-muted">Step {i + 1}</p>
                  <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <div className="grid gap-8 lg:grid-cols-[1fr_1.5fr] lg:items-center lg:gap-12">
            <div>
              <h2 className="text-3xl font-semibold">Open it in the morning and see your day</h2>
              <p className="mt-4 text-muted">
                Who arrives, who leaves, who has not paid yet and what needs you first. It works in the browser on
                your phone, so the owner, the front desk and housekeeping all look at the same thing.
              </p>
              <LinkButton href="/features" variant="quiet" className="-ml-4 mt-3">
                Everything it does
              </LinkButton>
            </div>
            <figure>
              <div className="overflow-hidden rounded-lg border border-border bg-surface">
                <Image
                  src="/marketing/product-desktop.jpg"
                  alt="The Property OS bookings list on a desktop screen, with a menu on the left and a table of bookings with dates, amounts and status."
                  width={1200}
                  height={760}
                  sizes="(min-width: 1024px) 700px, 100vw"
                  className="h-auto w-full"
                />
              </div>
              <figcaption className="mt-2 text-sm text-muted">A screenshot of the app, showing demo data.</figcaption>
            </figure>
          </div>
        </section>

        <section className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
            <h2 className="max-w-xl text-3xl font-semibold">What is in the box</h2>
            <dl className="mt-8 grid gap-x-10 gap-y-6 md:grid-cols-2">
              {INCLUDED.map(([title, body]) => (
                <div key={title}>
                  <dt className="font-semibold">{title}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-muted">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <h2 className="text-3xl font-semibold">Pricing</h2>
          <p className="mt-3 max-w-xl text-muted">
            A flat monthly price in rand, excl. VAT. Every plan starts with a 14-day free trial.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.name} className="flex flex-col rounded-lg border border-border bg-surface p-5">
                <h3 className="text-lg font-semibold">{p.name}</h3>
                <p className="mt-1 text-sm text-muted">{p.limits.slice(0, 2).join(', ')}</p>
                <p className="mt-4">
                  <span className="tabular text-3xl font-semibold">R{p.price}</span>
                  <span className="text-sm text-muted"> a month</span>
                </p>
                <LinkButton href={`/register?plan=${p.plan}`} variant="secondary" className="mt-5">
                  Start free trial
                </LinkButton>
              </div>
            ))}
          </div>
          <p className="mt-5 text-sm">
            <Link href="/pricing" className="font-medium text-primary underline-offset-4 hover:underline">
              Compare the plans
            </Link>
          </p>
        </section>

        <section className="border-t border-border bg-surface">
          <div className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
            <h2 className="text-3xl font-semibold">Questions owners ask</h2>
            <div className="mt-8">
              <Faq items={FAQS} />
            </div>
          </div>
        </section>

        <section className="bg-primary text-on-primary">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-12 sm:py-14 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-semibold sm:text-3xl">Set up your first room tonight</h2>
              <p className="mt-2 max-w-lg opacity-90">
                Name, rooms, how guests pay, and you have a booking link. No card needed for the 14 days.
              </p>
            </div>
            <LinkButton href="/register?plan=professional" variant="secondary">
              Start your free trial
            </LinkButton>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
