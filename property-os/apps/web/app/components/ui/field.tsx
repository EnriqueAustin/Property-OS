'use client';

import { createContext, useContext, useId } from 'react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cx } from './cx';

const FieldContext = createContext<{ id: string; describedBy?: string; invalid: boolean } | null>(null);

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  className?: string;
  children: ReactNode;
}

/** Wrap exactly one Input, Select or Textarea; it picks up the label, hint and error by itself. */
export function Field({ label, hint, error, optional, className, children }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || hint;
  return (
    <FieldContext.Provider value={{ id, describedBy: note ? noteId : undefined, invalid: !!error }}>
      <div className={cx('min-w-0', className)}>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
          {label}
          {optional && <span className="font-normal text-muted"> (optional)</span>}
        </label>
        {children}
        {note && (
          <p id={noteId} role={error ? 'alert' : undefined} className={cx('mt-1.5 text-sm', error ? 'text-critical' : 'text-muted')}>
            {note}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

const CONTROL =
  'block w-full rounded-md border bg-surface px-3 text-base text-ink placeholder:text-muted md:text-sm disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted';

function useControl(className?: string) {
  const field = useContext(FieldContext);
  return {
    id: field?.id,
    'aria-describedby': field?.describedBy,
    'aria-invalid': field?.invalid || undefined,
    className: cx(CONTROL, field?.invalid ? 'border-critical' : 'border-control', className),
  };
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...useControl(cx('h-11', className))} {...rest} />;
}

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...useControl(cx('h-11', className))} {...rest} />;
}

export function Textarea({ className, rows = 3, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} {...useControl(cx('py-2.5', className))} {...rest} />;
}
