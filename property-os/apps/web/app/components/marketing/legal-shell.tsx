import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';

export default function LegalShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12 sm:py-16">
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
        <p className="text-sm text-slate-700">
          <strong>Draft — not yet legally reviewed.</strong> Have this document reviewed and adapted by a qualified
          South African attorney before relying on it or presenting it to customers. Bracketed <code>[placeholders]</code>{' '}
          must be completed.
        </p>
      </div>

      <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
      <p className="text-sm text-muted mt-2">Last updated: {updated}</p>

      <div className="legal-body mt-8 space-y-6 text-sm leading-relaxed text-slate-700">{children}</div>
    </div>
  );
}
