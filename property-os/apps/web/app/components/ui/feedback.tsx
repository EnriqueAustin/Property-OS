'use client';

import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { Button } from './button';
import { cx } from './cx';

const NOTICE = {
  info: ['bg-info-soft text-info', Info],
  attention: ['bg-attention-soft text-attention-ink', TriangleAlert],
  positive: ['bg-positive-soft text-positive', CircleCheck],
  critical: ['bg-critical-soft text-critical', CircleAlert],
} as const;

export function Notice({ tone = 'info', children, action, className }: { tone?: keyof typeof NOTICE; children: ReactNode; action?: ReactNode; className?: string }) {
  const [color, Icon] = NOTICE[tone];
  return (
    <div role={tone === 'critical' ? 'alert' : 'status'} className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md px-4 py-3 text-sm', color, className)}>
      <Icon size={18} className="shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = "This didn't load", message, onRetry }: { title?: string; message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{message}</p>}
      {onRetry && (
        <Button variant="secondary" onClick={onRetry} className="mt-4">
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('animate-pulse rounded bg-sunken', className ?? 'h-4 w-full')} />;
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="divide-y divide-border">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4 md:px-5">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="ml-auto h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
