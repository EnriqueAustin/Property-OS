import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Get in touch with the Property OS team for sales, support or POPIA and data protection enquiries.',
  alternates: { canonical: '/contact' },
};

const CHANNELS = [
  { title: 'Sales & general', value: '[sales@yourdomain.co.za]', note: 'Questions about plans, demos and onboarding.' },
  { title: 'Support', value: '[support@yourdomain.co.za]', note: 'For existing customers needing a hand.' },
  { title: 'Privacy / Information Officer', value: '[privacy@yourdomain.co.za]', note: 'POPIA requests, data access and erasure.' },
];

const DETAILS = [
  ['Company', '[Company Name] (Pty) Ltd'],
  ['Registration no.', '[Company registration number]'],
  ['Registered address', '[Registered business address]'],
  ['Information Officer', '[Information Officer name & contact]'],
];

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
      <h1 className="text-4xl font-semibold">Contact us</h1>
      <p className="mt-4 text-lg text-muted">
        We&apos;re a South African team building for South African properties. Reach out and we&apos;ll get back to you.
      </p>

      <dl className="mt-10 divide-y divide-border border-y border-border">
        {CHANNELS.map((c) => (
          <div key={c.title} className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:gap-6">
            <dt className="font-semibold">{c.title}</dt>
            <dd>
              <p className="break-words">{c.value}</p>
              <p className="mt-0.5 text-sm text-muted">{c.note}</p>
            </dd>
          </div>
        ))}
      </dl>

      <section className="mt-10 rounded-lg border border-border bg-surface p-5">
        <h2 className="text-base font-semibold">Registered details</h2>
        <dl className="mt-4 space-y-2 text-sm">
          {DETAILS.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
              <dt className="shrink-0 text-muted sm:w-40">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-muted">
          Replace the bracketed placeholders with your registered details before going live.
        </p>
      </section>
    </div>
  );
}
