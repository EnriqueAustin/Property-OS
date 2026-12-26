'use client';

import type { InputHTMLAttributes, ReactNode } from 'react';

interface CheckRowProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> {
  label: ReactNode;
  hint?: ReactNode;
}

export function CheckRow({ label, hint, ...rest }: CheckRowProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" {...rest} />
      <span className="min-w-0">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-muted">{hint}</span>}
      </span>
    </label>
  );
}
