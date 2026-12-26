'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { cx } from './cx';
import { EmptyState, ErrorState, SkeletonRows } from './feedback';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
  /** Hidden between 768px and 1279px when the table gets tight. */
  wideOnly?: boolean;
}

interface DataListProps<T> {
  /** Names the table for screen readers. */
  label: string;
  rows: T[] | null;
  rowKey: (row: T) => string;
  columns: Column<T>[];
  /** Phone layout: what matters most, top left; status or amount, top right; the rest below. */
  phone: (row: T) => { title: ReactNode; aside?: ReactNode; detail?: ReactNode };
  onOpen?: (row: T) => void;
  href?: (row: T) => string;
  /** Read out for the open action, e.g. "Open booking for Priya Naidoo". */
  openLabel?: (row: T) => string;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  empty: { title: string; body?: ReactNode; action?: ReactNode };
}

export function DataList<T>({ label, rows, rowKey, columns, phone, onOpen, href, openLabel, loading, error, onRetry, empty }: DataListProps<T>) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (loading || !rows) return <SkeletonRows />;
  if (rows.length === 0) return <EmptyState title={empty.title} action={empty.action}>{empty.body}</EmptyState>;

  const opens = !!(onOpen || href);
  const opener = (row: T, children: ReactNode, className: string) =>
    href ? (
      <Link href={href(row)} aria-label={openLabel?.(row)} className={className}>{children}</Link>
    ) : onOpen ? (
      <button type="button" onClick={() => onOpen(row)} aria-label={openLabel?.(row)} className={className}>{children}</button>
    ) : (
      <div className={className}>{children}</div>
    );

  return (
    <>
      <ul className="divide-y divide-border md:hidden" aria-label={label}>
        {rows.map((row) => {
          const p = phone(row);
          return (
            <li key={rowKey(row)}>
              {opener(
                row,
                <>
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-medium">{p.title}</span>
                    {p.aside && <span className="shrink-0 text-right text-sm">{p.aside}</span>}
                  </span>
                  {p.detail && <span className="mt-1 block text-sm text-muted">{p.detail}</span>}
                </>,
                cx('block min-h-11 w-full px-4 py-3 text-left', opens && 'active:bg-sunken'),
              )}
            </li>
          );
        })}
      </ul>
      <table className="hidden w-full text-sm md:table" aria-label={label}>
        <thead>
          <tr className="border-b border-border text-left text-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-4 py-2.5 font-medium first:pl-5 last:pr-5', c.align === 'right' && 'text-right', c.wideOnly && 'hidden xl:table-cell')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cx(opens && 'hover:bg-sunken')}>
              {columns.map((c, i) => (
                <td key={c.key} className={cx('px-4 py-3 first:pl-5 last:pr-5', c.align === 'right' && 'text-right tabular', c.wideOnly && 'hidden xl:table-cell')}>
                  {i === 0 && opens ? opener(row, c.cell(row), 'text-left font-medium text-primary hover:underline') : c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
