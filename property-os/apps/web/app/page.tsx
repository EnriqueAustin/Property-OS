import Link from 'next/link';
import type { Metadata } from 'next';
import {
  Check, X, ShieldCheck, Wallet, RefreshCw, MessageCircle, Globe, Receipt,
  Calendar, Percent, Smartphone, ArrowRight, Star,
} from 'lucide-react';
import MarketingNav from './components/marketing/nav';
import MarketingFooter from './components/marketing/footer';

export const metadata: Metadata = {
  title: 'Commission-free booking engine & PMS for SA guesthouses',
  description:
    'Property OS is a South African booking engine and property management system for guesthouses, B&Bs and lodges. Take commission-free direct bookings in ZAR with PayFast, EFT and SnapScan, sync availability with Booking.com and Airbnb, and stay POPIA compliant.',
  alternates: { canonical: '/' },
};

const VALUE_PROPS = [
  {
    icon: Wallet,
    title: 'Get paid in ZAR, locally',
    body: 'Take deposits and payments through PayFast, EFT and SnapScan — the methods your South African guests already trust. No forced foreign gateways.',
  },
  {
    icon: Percent,
    title: 'Zero booking commission',
    body: 'Your direct booking engine charges 0% commission. One direct booking can save the R450+ you would have paid an OTA. The system pays for itself.',
  },
  {
    icon: RefreshCw,
    title: 'Two-way iCal sync',
    body: 'Keep your calendar in step with Booking.com and Airbnb via iCal, so you stop double-booking rooms across channels.',
  },
  {
    icon: ShieldCheck,
    title: 'POPIA from day one',
    body: 'Built-in guest consent capture, data export and erasure, and an operator agreement for the Protection of Personal Information Act.',
  },
  {
    icon: Receipt,
    title: 'Tourism levy ready',
    body: 'Track and apply the tourism levy on bookings, with guest registers and reporting that fit South African compliance.',
  },
  {
    icon: MessageCircle,
    title: 'WhatsApp — coming soon',
    body: 'Guest confirmations and reminders over WhatsApp, the channel SA travellers actually read. On our near-term roadmap.',
  },
];

const FEATURES = [
  {
    icon: Globe,
    title: 'A booking engine that looks like your brand',
    body: 'Embed a fast, mobile-first booking widget on your own website. Guests see your rooms, your rates and your photos — then pay you directly in rands.',
    points: ['Real-time availability', 'Deposits & cancellation policies', 'Promo codes & packages', 'Instant email confirmations'],
  },
  {
    icon: Calendar,
    title: 'Front desk, calendar & housekeeping in one place',
    body: 'Manage arrivals, departures, folios and room status from a single dashboard that works on your phone during load-shedding.',
    points: ['Drag-free availability calendar', 'Guest folios & invoicing', 'Housekeeping board', 'Rate & inventory management'],
  },
  {
    icon: Smartphone,
    title: 'Run it from anywhere',
    body: 'A mobile-optimised dashboard means you can confirm a booking or check tonight’s arrivals from your phone on 4G — no desktop required.',
    points: ['Multi-property support', 'Staff roles & permissions', 'Accounting integrations', 'Audit log of every change'],
  },
];

const COMPARISON: { feature: string; us: boolean | string; nb: boolean | string }[] = [
  { feature: 'Commission-free direct booking engine', us: true, nb: true },
  { feature: 'Transparent flat monthly pricing', us: 'From R299/mo', nb: 'Base fee + per-booking' },
  { feature: 'Mobile-first dashboard', us: true, nb: 'Limited' },
  { feature: 'PayFast / EFT / SnapScan', us: true, nb: true },
  { feature: 'iCal sync (Booking.com / Airbnb)', us: true, nb: true },
  { feature: 'Built-in POPIA tooling', us: true, nb: 'Partial' },
  { feature: '14-day free trial, no card', us: true, nb: false },
  { feature: 'Self-serve setup', us: '~30 minutes', nb: 'Assisted setup' },
];

const PLANS = [
  { name: 'Starter', price: 299, blurb: '1 property, up to 10 rooms', plan: 'starter' },
  { name: 'Professional', price: 699, blurb: '3 properties, up to 40 rooms', plan: 'professional', featured: true },
  { name: 'Business', price: 1499, blurb: '10 properties, up to 200 rooms', plan: 'business' },
];

const FAQS = [
  {
    q: 'Do I have to leave NightsBridge to use Property OS?',
    a: 'No. Many owners start by using Property OS only for commission-free direct bookings on their website while keeping their existing channel manager, then switch over once they are comfortable.',
  },
  {
    q: 'How do guests pay?',
    a: 'Through South African methods your guests already use — PayFast (card & instant EFT), manual EFT and SnapScan. You receive the funds directly; Property OS does not take a cut of the booking.',
  },
  {
    q: 'Is it POPIA compliant?',
    a: 'Property OS is built around POPIA. We capture guest consent, let guests export or erase their data, and provide an operator agreement (a POPIA section 21 arrangement) so your property stays the responsible party while we act as operator. Have the agreement reviewed by your attorney before signing.',
  },
  {
    q: 'What does the free trial include?',
    a: 'Every plan starts with a 14-day free trial — no credit card required. You get full access so you can take real bookings before you decide.',
  },
  {
    q: 'Can I connect Booking.com and Airbnb?',
    a: 'Yes, via two-way iCal sync so your availability stays aligned across channels. Deeper direct OTA connectivity is on our roadmap.',
  },
];

function Cell({ value }: { value: boolean | string }) {
  if (value === true) return <Check className="mx-auto text-accent" size={18} />;
  if (value === false) return <X className="mx-auto text-slate-300" size={18} />;
  return <span className="text-sm text-slate-600">{value}</span>;
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-bg">
      <MarketingNav />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-primary/5 to-transparent" aria-hidden />
        <div className="relative max-w-6xl mx-auto px-4 py-20 sm:py-28 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-slate-600">
            <ShieldCheck size={14} className="text-accent" /> Built for South African hospitality
          </span>
          <h1 className="mt-6 text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 max-w-3xl mx-auto">
            Commission-free direct bookings for your guesthouse
          </h1>
          <p className="mt-5 text-lg text-slate-600 max-w-2xl mx-auto">
            Property OS is the ZAR booking engine and property management system for South African guesthouses, B&amp;Bs
            and lodges. Take direct bookings with PayFast, EFT and SnapScan — and stop handing commission to the OTAs.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/register?plan=professional"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition"
            >
              Start your 14-day free trial <ArrowRight size={18} />
            </Link>
            <Link
              href="/features"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-border bg-white text-slate-700 font-medium hover:bg-slate-50 transition"
            >
              See features
            </Link>
          </div>
          <p className="mt-4 text-sm text-muted">No credit card required &middot; Set up in about 30 minutes</p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted">
            <span className="flex items-center gap-1"><Check size={14} className="text-accent" /> PayFast &amp; EFT</span>
            <span className="flex items-center gap-1"><Check size={14} className="text-accent" /> SnapScan</span>
            <span className="flex items-center gap-1"><Check size={14} className="text-accent" /> POPIA tooling</span>
            <span className="flex items-center gap-1"><Check size={14} className="text-accent" /> Booking.com &amp; Airbnb iCal</span>
          </div>
        </div>
      </section>

      {/* Value props */}
      <section className="max-w-6xl mx-auto px-4 py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold text-slate-900">Everything a SA property actually needs</h2>
          <p className="mt-3 text-slate-600">Local payments, local compliance, and the channels your guests actually use.</p>
        </div>
        <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {VALUE_PROPS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-xl border border-border bg-white p-6 shadow-sm">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon size={20} />
              </div>
              <h3 className="mt-4 font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Feature sections */}
      <section className="bg-white border-y border-border">
        <div className="max-w-6xl mx-auto px-4 py-16 space-y-16">
          {FEATURES.map(({ icon: Icon, title, body, points }, i) => (
            <div key={title} className={`grid lg:grid-cols-2 gap-10 items-center ${i % 2 === 1 ? 'lg:[&>div:first-child]:order-2' : ''}`}>
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Icon size={20} />
                </div>
                <h3 className="mt-4 text-2xl font-bold text-slate-900">{title}</h3>
                <p className="mt-3 text-slate-600 leading-relaxed">{body}</p>
                <ul className="mt-4 grid sm:grid-cols-2 gap-2">
                  {points.map((p) => (
                    <li key={p} className="flex items-center gap-2 text-sm text-slate-700">
                      <Check size={16} className="text-accent shrink-0" /> {p}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-border bg-gradient-to-br from-primary/5 to-accent/5 h-56 sm:h-64 flex items-center justify-center">
                <Icon size={64} className="text-primary/30" />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="max-w-5xl mx-auto px-4 py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold text-slate-900">Property OS vs NightsBridge</h2>
          <p className="mt-3 text-slate-600">
            A factual comparison. NightsBridge is an established South African product; Property OS is a modern,
            mobile-first alternative with transparent pricing.
          </p>
        </div>
        <div className="mt-10 overflow-x-auto">
          <table className="w-full min-w-[520px] border border-border rounded-xl overflow-hidden bg-white text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-border">
                <th className="px-4 py-3 text-sm font-semibold text-slate-700">Feature</th>
                <th className="px-4 py-3 text-sm font-semibold text-primary text-center">Property OS</th>
                <th className="px-4 py-3 text-sm font-semibold text-slate-600 text-center">NightsBridge</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((row, i) => (
                <tr key={row.feature} className={i % 2 ? 'bg-slate-50/50' : ''}>
                  <td className="px-4 py-3 text-sm text-slate-700">{row.feature}</td>
                  <td className="px-4 py-3 text-center"><Cell value={row.us} /></td>
                  <td className="px-4 py-3 text-center"><Cell value={row.nb} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted text-center">
          Comparison based on publicly available information and intended for general guidance. NightsBridge is a
          trademark of its respective owner and is not affiliated with Property OS.
        </p>
      </section>

      {/* Testimonials (placeholders) */}
      <section className="bg-white border-y border-border">
        <div className="max-w-6xl mx-auto px-4 py-16">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-3xl font-bold text-slate-900">What early properties say</h2>
            <p className="mt-3 text-sm text-muted">
              Placeholder testimonials — these are examples only and will be replaced with real customer quotes.
            </p>
          </div>
          <div className="mt-10 grid sm:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="rounded-xl border border-dashed border-border bg-slate-50 p-6">
                <div className="flex gap-1 text-amber-400">
                  {[0, 1, 2, 3, 4].map((s) => <Star key={s} size={14} className="fill-amber-400" />)}
                </div>
                <p className="mt-3 text-sm text-slate-500 italic">
                  &ldquo;[Placeholder testimonial — a real quote from an early guesthouse owner will appear here.]&rdquo;
                </p>
                <div className="mt-4 flex items-center gap-3">
                  <div className="h-9 w-9 rounded-full bg-slate-200" />
                  <div>
                    <p className="text-sm font-medium text-slate-500">[Owner name]</p>
                    <p className="text-xs text-muted">[Property], [Town]</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing teaser */}
      <section className="max-w-6xl mx-auto px-4 py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold text-slate-900">Simple, transparent pricing</h2>
          <p className="mt-3 text-slate-600">All plans include a 14-day free trial. Prices in ZAR per month, excl. VAT.</p>
        </div>
        <div className="mt-12 grid sm:grid-cols-3 gap-6 items-start">
          {PLANS.map((p) => (
            <div
              key={p.name}
              className={`rounded-2xl border bg-white p-6 shadow-sm ${p.featured ? 'border-primary ring-2 ring-primary/20' : 'border-border'}`}
            >
              {p.featured && (
                <span className="inline-block mb-3 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  Most popular
                </span>
              )}
              <h3 className="text-lg font-semibold text-slate-900">{p.name}</h3>
              <p className="mt-1 text-sm text-muted">{p.blurb}</p>
              <p className="mt-4">
                <span className="text-3xl font-bold text-slate-900">R{p.price}</span>
                <span className="text-sm text-muted">/mo</span>
              </p>
              <Link
                href={`/register?plan=${p.plan}`}
                className={`mt-5 block text-center px-4 py-2.5 rounded-lg text-sm font-medium transition ${
                  p.featured ? 'bg-primary text-white hover:bg-primary-dark' : 'border border-border text-slate-700 hover:bg-slate-50'
                }`}
              >
                Start free trial
              </Link>
            </div>
          ))}
        </div>
        <div className="mt-8 text-center">
          <Link href="/pricing" className="text-sm font-medium text-primary hover:underline">
            Compare all plans &rarr;
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-white border-t border-border">
        <div className="max-w-3xl mx-auto px-4 py-16">
          <h2 className="text-3xl font-bold text-slate-900 text-center">Frequently asked questions</h2>
          <div className="mt-10 divide-y divide-border border-y border-border">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex cursor-pointer items-center justify-between gap-4 text-sm font-medium text-slate-900 list-none">
                  {f.q}
                  <span className="text-muted transition-transform group-open:rotate-45 text-lg leading-none">+</span>
                </summary>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="max-w-6xl mx-auto px-4 py-20">
        <div className="rounded-2xl bg-primary px-6 py-14 text-center text-white">
          <h2 className="text-3xl font-bold">Start taking commission-free bookings</h2>
          <p className="mt-3 text-white/80 max-w-xl mx-auto">
            Set up in about 30 minutes and take real bookings during your 14-day free trial. No credit card required.
          </p>
          <Link
            href="/register?plan=professional"
            className="mt-7 inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-white text-primary font-medium hover:bg-slate-100 transition"
          >
            Start your free trial <ArrowRight size={18} />
          </Link>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
