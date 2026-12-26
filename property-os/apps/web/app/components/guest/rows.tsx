import type { ReactNode } from 'react';
import { cx } from '../ui';

export interface Row {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  tone?: 'positive';
}

export function Rows({ rows, className }: { rows: Row[]; className?: string }) {
  return (
    <dl className={cx('divide-y divide-border text-sm', className)}>
      {rows.map((row, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className={row.strong ? 'font-semibold' : 'text-muted'}>{row.label}</dt>
          <dd className={cx('min-w-0 text-right', row.strong && 'font-semibold', row.tone === 'positive' && 'text-positive')}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
