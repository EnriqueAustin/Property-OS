import { TriangleAlert } from 'lucide-react';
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
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <div role="note" className="mb-6 flex items-start gap-3 rounded-md bg-attention-soft p-4 text-attention-ink">
        <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p className="text-sm">
          <strong>Draft — not yet legally reviewed.</strong> Have this document reviewed and adapted by a qualified
          South African attorney before relying on it or presenting it to customers. Bracketed <code>[placeholders]</code>{' '}
          must be completed.
        </p>
      </div>

      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted">Last updated: {updated}</p>

      <div className="legal-body mt-8 space-y-6 text-sm leading-relaxed text-ink">{children}</div>
    </div>
  );
}
