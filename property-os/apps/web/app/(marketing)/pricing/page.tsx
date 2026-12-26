import Link from 'next/link';
import type { Metadata } from 'next';
import { Check, X } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Simple, transparent ZAR pricing for Property OS. Starter R299, Professional R699 and Business R1499 per month (excl. VAT), each with a 14-day free trial and no credit card required.',
  alternates: { canonical: '/pricing' },
};

type Plan = {
  name: string;
  price: number;
  plan: string;
  tagline: string;
  featured?: boolean;
  limits: { properties: string; rooms: string; staff: string; channels: string };
};

const PLANS: Plan[] = [
  {
    name: 'Starter',
    price: 299,
    plan: 'starter',
    tagline: 'For a single small guesthouse or B&B getting started with direct bookings.',
    limits: { properties: '1 property', rooms: 'Up to 10 rooms', staff: '3 staff seats', channels: '2 channel connections' },
  },
  {
    name: 'Professional',
    price: 699,
    plan: 'professional',
    tagline: 'For growing properties that want more rooms, staff and channels.',
    featured: true,
    limits: { properties: '3 properties', rooms: 'Up to 40 rooms', staff: '10 staff seats', channels: '6 channel connections' },
  },
  {
    name: 'Business',
    price: 1499,
    plan: 'business',
    tagline: 'For groups and lodges running multiple properties at scale.',
    limits: { properties: '10 properties', rooms: 'Up to 200 rooms', staff: '50 staff seats', channels: '20 channel connections' },
  },
];

const MATRIX: { label: string; values: [string | boolean, string | boolean, string | boolean] }[] = [
  { label: 'Properties', values: ['1', '3', '10'] },
  { label: 'Rooms', values: ['10', '40', '200'] },
  { label: 'Staff seats', values: ['3', '10', '50'] },
  { label: 'Channel connections (iCal)', values: ['2', '6', '20'] },
  { label: 'Commission-free booking engine', values: [true, true, true] },
  { label: 'PayFast / EFT / SnapScan', values: [true, true, true] },
  { label: 'POPIA consent, export & erasure', values: [true, true, true] },
  { label: 'Tourism levy tracking', values: [true, true, true] },
  { label: 'Booking.com & Airbnb iCal sync', values: [true, true, true] },
  { label: 'Housekeeping & front desk', values: [true, true, true] },
  { label: 'Accounting integrations', values: [false, true, true] },
  { label: 'Multi-property dashboard', values: [false, true, true] },
  { label: 'Priority support', values: [false, false, true] },
];

function MatrixCell({ value }: { value: string | boolean }) {
  if (value === true) return <Check className="mx-auto text-accent" size={18} />;
  if (value === false) return <X className="mx-auto text-slate-300" size={18} />;
  return <span className="text-sm text-slate-700">{value}</span>;
}

export default function PricingPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-16">
      <div className="text-center max-w-2xl mx-auto">
        <h1 className="text-4xl font-bold text-slate-900">Pricing</h1>
        <p className="mt-4 text-slate-600">
          Flat monthly pricing with no per-booking commission. Every plan starts with a 14-day free trial — no credit
          card required. Prices in ZAR per month, excl. VAT.
        </p>
      </div>

      {/* Plan cards */}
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
            <h2 className="text-lg font-semibold text-slate-900">{p.name}</h2>
            <p className="mt-1 text-sm text-muted min-h-[40px]">{p.tagline}</p>
            <p className="mt-4">
              <span className="text-3xl font-bold text-slate-900">R{p.price}</span>
              <span className="text-sm text-muted">/mo excl. VAT</span>
            </p>
            <Link
              href={`/register?plan=${p.plan}`}
              className={`mt-5 block text-center px-4 py-2.5 rounded-lg text-sm font-medium transition ${
                p.featured ? 'bg-primary text-white hover:bg-primary-dark' : 'border border-border text-slate-700 hover:bg-slate-50'
              }`}
            >
              Start 14-day free trial
            </Link>
            <ul className="mt-6 space-y-2 text-sm text-slate-700">
              {Object.values(p.limits).map((l) => (
                <li key={l} className="flex items-center gap-2">
                  <Check size={16} className="text-accent shrink-0" /> {l}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Comparison table */}
      <div className="mt-16">
        <h2 className="text-2xl font-bold text-slate-900 text-center">Compare plans</h2>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[640px] border border-border rounded-xl overflow-hidden bg-white">
            <thead>
              <tr className="bg-slate-50 border-b border-border">
                <th className="px-4 py-3 text-left text-sm font-semibold text-slate-700">Feature</th>
                {PLANS.map((p) => (
                  <th key={p.name} className="px-4 py-3 text-center text-sm font-semibold text-slate-700">
                    {p.name}
                    <span className="block text-xs font-normal text-muted">R{p.price}/mo</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MATRIX.map((row, i) => (
                <tr key={row.label} className={i % 2 ? 'bg-slate-50/50' : ''}>
                  <td className="px-4 py-3 text-sm text-slate-700">{row.label}</td>
                  {row.values.map((v, idx) => (
                    <td key={idx} className="px-4 py-3 text-center">
                      <MatrixCell value={v} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-muted">
        VAT is charged in addition to the prices shown where applicable. Channel connections use iCal sync. Plan limits
        may change during our beta.
      </p>
    </div>
  );
}
