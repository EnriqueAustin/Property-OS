import type { Metadata } from 'next';
import { Check, Minus } from 'lucide-react';
import { LinkButton } from '../../components/ui';
import { PLANS } from '../../components/marketing/plans';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Simple, transparent ZAR pricing for Property OS. Starter R299, Professional R699 and Business R1499 per month (excl. VAT), each with a 14-day free trial and no credit card required.',
  alternates: { canonical: '/pricing' },
};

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
  if (value === true) {
    return (
      <>
        <Check size={18} className="mx-auto text-positive" aria-hidden />
        <span className="sr-only">Included</span>
      </>
    );
  }
  if (value === false) {
    return (
      <>
        <Minus size={18} className="mx-auto text-muted" aria-hidden />
        <span className="sr-only">Not included</span>
      </>
    );
  }
  return <span className="tabular text-sm">{value}</span>;
}

const GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(3,4.25rem)] items-center gap-x-1 sm:grid-cols-[minmax(0,1fr)_repeat(3,7rem)]';

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <header className="max-w-2xl">
        <h1 className="text-4xl font-semibold">Pricing</h1>
        <p className="mt-4 text-lg text-muted">
          A flat monthly price with no booking commission from us. Every plan starts with a 14-day free trial, no
          credit card required. Prices in ZAR per month, excl. VAT.
        </p>
      </header>

      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        {PLANS.map((p) => (
          <section key={p.name} className="flex flex-col rounded-lg border border-border bg-surface p-5">
            <h2 className="text-lg font-semibold">{p.name}</h2>
            <p className="mt-1 text-sm text-muted sm:min-h-[4.5rem]">{p.tagline}</p>
            <p className="mt-4">
              <span className="tabular text-3xl font-semibold">R{p.price}</span>
              <span className="text-sm text-muted"> a month, excl. VAT</span>
            </p>
            <ul className="mt-5 flex-1 space-y-2 text-sm">
              {p.limits.map((l) => (
                <li key={l} className="flex items-center gap-2">
                  <Check size={16} className="shrink-0 text-positive" aria-hidden /> {l}
                </li>
              ))}
            </ul>
            <LinkButton
              href={`/register?plan=${p.plan}`}
              variant={p.plan === 'professional' ? 'primary' : 'secondary'}
              className="mt-6"
            >
              Start 14-day free trial
            </LinkButton>
          </section>
        ))}
      </div>

      <section className="mt-14" aria-labelledby="compare">
        <h2 id="compare" className="text-2xl font-semibold">Compare plans</h2>
        <div role="table" aria-label="Plan comparison" className="mt-6 rounded-lg border border-border bg-surface">
          <div role="row" className={`${GRID} border-b border-border px-3 py-3 sm:px-4`}>
            <span role="columnheader" className="sr-only">Feature</span>
            <span aria-hidden />
            {PLANS.map((p) => (
              <span key={p.name} role="columnheader" className="text-center text-xs font-semibold sm:text-sm">
                {p.name}
                <span className="tabular block font-normal text-muted">R{p.price}</span>
              </span>
            ))}
          </div>
          {MATRIX.map((row) => (
            <div key={row.label} role="row" className={`${GRID} border-b border-border px-3 py-2.5 last:border-b-0 sm:px-4`}>
              <span role="rowheader" className="pr-2 text-sm">{row.label}</span>
              {row.values.map((v, i) => (
                <span key={i} role="cell" className="text-center">
                  <MatrixCell value={v} />
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>

      <p className="mt-6 text-sm text-muted">
        VAT is charged in addition to the prices shown where applicable. Channel connections use iCal sync. Plan limits
        may change during our beta.
      </p>
    </div>
  );
}
