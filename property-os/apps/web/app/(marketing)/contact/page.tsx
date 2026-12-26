import type { Metadata } from 'next';
import { Mail, MessageCircle, ShieldCheck, MapPin } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Get in touch with the Property OS team for sales, support or POPIA and data protection enquiries.',
  alternates: { canonical: '/contact' },
};

const CHANNELS = [
  { icon: Mail, title: 'Sales & general', value: '[sales@yourdomain.co.za]', note: 'Questions about plans, demos and onboarding.' },
  { icon: MessageCircle, title: 'Support', value: '[support@yourdomain.co.za]', note: 'For existing customers needing a hand.' },
  { icon: ShieldCheck, title: 'Privacy / Information Officer', value: '[privacy@yourdomain.co.za]', note: 'POPIA requests, data access and erasure.' },
];

export default function ContactPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-16">
      <h1 className="text-4xl font-bold text-slate-900">Contact us</h1>
      <p className="mt-4 text-slate-600">
        We&apos;re a South African team building for South African properties. Reach out and we&apos;ll get back to you.
      </p>

      <div className="mt-10 grid sm:grid-cols-3 gap-4">
        {CHANNELS.map(({ icon: Icon, title, value, note }) => (
          <div key={title} className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon size={20} />
            </div>
            <h2 className="mt-3 font-semibold text-slate-900 text-sm">{title}</h2>
            <p className="mt-1 text-sm text-primary break-words">{value}</p>
            <p className="mt-1 text-xs text-muted">{note}</p>
          </div>
        ))}
      </div>

      <div className="mt-10 rounded-xl border border-border bg-white p-6">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <MapPin size={18} className="text-accent" /> Registered details
        </h2>
        <dl className="mt-4 space-y-2 text-sm text-slate-700">
          <div className="flex gap-2">
            <dt className="w-40 text-muted shrink-0">Company</dt>
            <dd>[Company Name] (Pty) Ltd</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-40 text-muted shrink-0">Registration no.</dt>
            <dd>[Company registration number]</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-40 text-muted shrink-0">Registered address</dt>
            <dd>[Registered business address]</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-40 text-muted shrink-0">Information Officer</dt>
            <dd>[Information Officer name &amp; contact]</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-muted">
          Replace the bracketed placeholders with your registered details before going live.
        </p>
      </div>
    </div>
  );
}
