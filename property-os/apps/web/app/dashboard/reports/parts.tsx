import type { ReactNode } from 'react';

export function Fact({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <dt className="min-w-0">
        <span className="font-medium">{label}</span>
        <span className="block text-sm text-muted">{children}</span>
      </dt>
      <dd className="tabular shrink-0 text-lg font-semibold">{value}</dd>
    </div>
  );
}

interface BarRow {
  key: string;
  name: string;
  value: number;
  text: ReactNode;
}

export function Bars({ rows, label, empty, max }: { rows: BarRow[]; label: string; empty: string; max?: number }) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul aria-label={label} className="space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span>{r.name}</span>
            <span className="tabular font-medium">{r.text}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min((r.value / top) * 100, 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
