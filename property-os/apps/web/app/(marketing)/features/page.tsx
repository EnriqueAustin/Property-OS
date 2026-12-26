import Link from 'next/link';
import type { Metadata } from 'next';
import {
  Globe, Calendar, Wallet, RefreshCw, ShieldCheck, Receipt, Users, BarChart3,
  Smartphone, MessageCircle, Package, ArrowRight,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Features',
  description:
    'A commission-free ZAR booking engine, calendar, front desk, housekeeping, channel iCal sync, POPIA tooling and SA payments (PayFast, EFT, SnapScan) — everything a South African guesthouse, B&B or lodge needs.',
  alternates: { canonical: '/features' },
};

const GROUPS = [
  {
    icon: Globe,
    title: 'Direct booking engine',
    body: 'A fast, mobile-first booking widget for your own website that takes commission-free bookings in rands.',
    points: ['Real-time availability search', 'Deposits & cancellation policies', 'Promo codes & add-on packages', 'Instant email confirmations'],
  },
  {
    icon: Wallet,
    title: 'South African payments',
    body: 'Collect deposits and payments through the methods your guests already use.',
    points: ['PayFast (card & instant EFT)', 'Manual EFT with reference tracking', 'SnapScan', 'Deposit & balance handling'],
  },
  {
    icon: Calendar,
    title: 'Calendar & front desk',
    body: 'See arrivals, departures and room status at a glance, and manage the whole stay lifecycle.',
    points: ['Availability calendar', 'Check-in / check-out', 'Guest folios & invoicing', 'Room & rate management'],
  },
  {
    icon: RefreshCw,
    title: 'Channel sync',
    body: 'Keep availability aligned with the big OTAs through two-way iCal so you stop double-booking.',
    points: ['Booking.com iCal', 'Airbnb iCal', 'Import & export calendars', 'Direct OTA connectivity on the roadmap'],
  },
  {
    icon: ShieldCheck,
    title: 'POPIA & compliance',
    body: 'Protect guest data and meet South African privacy obligations out of the box.',
    points: ['Guest consent capture', 'Data export & erasure', 'Operator agreement (POPIA s21)', 'Audit log of changes'],
  },
  {
    icon: Receipt,
    title: 'SA compliance extras',
    body: 'The local details that matter for guesthouses and lodges.',
    points: ['Tourism levy tracking', 'Guest register', 'ID / passport capture', 'ZAR invoicing'],
  },
  {
    icon: Users,
    title: 'Team & multi-property',
    body: 'Run one property or many, with the right access for each team member.',
    points: ['Staff roles & permissions', 'Multiple properties', 'Invitations', 'Per-property settings'],
  },
  {
    icon: BarChart3,
    title: 'Reporting & accounting',
    body: 'Understand performance and keep your books in sync.',
    points: ['Occupancy & revenue reports', 'Accounting integrations', 'Payment reconciliation', 'Exports'],
  },
  {
    icon: Package,
    title: 'Upsells & packages',
    body: 'Increase revenue per booking with add-ons at checkout.',
    points: ['Breakfast & extras', 'Per-night / per-guest pricing', 'Rate plans', 'Promo codes'],
  },
];

const ROADMAP = [
  { icon: MessageCircle, label: 'WhatsApp guest notifications' },
  { icon: Smartphone, label: 'Dedicated staff mobile app / PWA' },
  { icon: RefreshCw, label: 'Direct OTA (Booking.com / Airbnb) connectivity' },
];

export default function FeaturesPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-16">
      <div className="text-center max-w-2xl mx-auto">
        <h1 className="text-4xl font-bold text-slate-900">Everything you need to run your property</h1>
        <p className="mt-4 text-slate-600">
          Property OS brings your booking engine, calendar, payments and compliance into one mobile-first system built
          for South African hospitality.
        </p>
      </div>

      <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {GROUPS.map(({ icon: Icon, title, body, points }) => (
          <div key={title} className="rounded-xl border border-border bg-white p-6 shadow-sm">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon size={20} />
            </div>
            <h2 className="mt-4 font-semibold text-slate-900">{title}</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">{body}</p>
            <ul className="mt-4 space-y-1.5">
              {points.map((p) => (
                <li key={p} className="text-sm text-slate-700">&middot; {p}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Roadmap */}
      <div className="mt-16 rounded-2xl border border-border bg-white p-8">
        <h2 className="text-xl font-bold text-slate-900">On the roadmap</h2>
        <p className="mt-2 text-sm text-muted">Planned features we are actively working towards.</p>
        <div className="mt-6 grid sm:grid-cols-3 gap-4">
          {ROADMAP.map(({ icon: Icon, label }) => (
            <div key={label} className="flex items-center gap-3 rounded-lg border border-dashed border-border bg-slate-50 px-4 py-3">
              <Icon size={18} className="text-accent shrink-0" />
              <span className="text-sm text-slate-700">{label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-12 text-center">
        <Link
          href="/register?plan=professional"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition"
        >
          Start your 14-day free trial <ArrowRight size={18} />
        </Link>
      </div>
    </div>
  );
}
