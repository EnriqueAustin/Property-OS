
interface ConsentProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  /** The property has a cancellation policy the guest acknowledges. */
  hasCancellationPolicy?: boolean;
}

/** The POPIA consent and terms wording used wherever a guest commits to a booking. */
export function Consent({ checked, onChange, error, hasCancellationPolicy }: ConsentProps) {
  return (
    <div>
      <label className="flex min-h-11 items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'consent-error' : undefined}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <span className="text-sm leading-relaxed text-muted">
          I agree to the processing of my personal information in line with the{' '}
          <span className="font-medium text-ink">Protection of Personal Information Act (POPIA)</span> and the{' '}
          <a href="/legal/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
            Privacy Policy
          </a>
          .{hasCancellationPolicy && <> I acknowledge the property&apos;s cancellation policy.</>} By confirming this booking, I accept the{' '}
          <a href="/legal/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
            terms and conditions
          </a>
          .
        </span>
      </label>
      {error && (
        <p id="consent-error" role="alert" className="mt-1.5 text-sm text-critical">
          {error}
        </p>
      )}
    </div>
  );
}
