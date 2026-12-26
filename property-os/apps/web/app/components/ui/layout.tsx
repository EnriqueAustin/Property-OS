import type { ReactNode } from 'react';
import { cx } from './cx';
import { formatCurrency } from '../../lib/format';

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

interface PanelProps {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Drop the inner padding when the content is a list that runs edge to edge. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

export function Panel({ title, description, actions, flush, className, children }: PanelProps) {
  return (
    <section className={cx('rounded-lg border border-border bg-surface', className)}>
      {(title || actions) && (
        <div className={cx('flex flex-wrap items-center justify-between gap-3 px-4 pt-4 md:px-5', flush && 'border-b border-border pb-3')}>
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={flush ? undefined : 'p-4 md:p-5'}>{children}</div>
    </section>
  );
}

export function Money({ amount, currency, className }: { amount: number | string | null | undefined; currency?: string; className?: string }) {
  const value = Number(amount);
  return (
    <span className={cx('tabular whitespace-nowrap', className)}>
      {amount === null || amount === undefined || Number.isNaN(value) ? '–' : formatCurrency(value, currency)}
    </span>
  );
}
