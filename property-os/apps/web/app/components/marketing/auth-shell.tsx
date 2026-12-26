import type { ReactNode } from 'react';
import { Wordmark } from './brand';

interface AuthShellProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export default function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <main className="flex min-h-screen flex-col items-center bg-bg px-4 pb-10 pt-4 sm:justify-center sm:pt-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 -ml-1">
          <Wordmark />
        </div>
        <div className="rounded-lg border border-border bg-surface p-5 sm:p-6">
          <h1 className="text-xl font-semibold">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
          <div className="mt-5">{children}</div>
        </div>
        {footer && <div className="mt-5 text-center text-sm text-muted">{footer}</div>}
      </div>
    </main>
  );
}
