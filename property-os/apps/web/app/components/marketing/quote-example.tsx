import { cx } from '../ui/cx';

const ROWS: [string, string][] = [
  ['Room', 'Garden Room, 2 guests'],
  ['Dates', '12 to 14 March 2027, 2 nights'],
  ['Total', 'R 2 400,00'],
  ['Deposit to confirm', 'R 1 200,00'],
];

/** A made-up quote that mirrors the message the app writes. Always labelled as an example. */
export default function QuoteExample({ className }: { className?: string }) {
  return (
    <figure className={cx('rounded-lg border border-border bg-surface', className)}>
      <figcaption className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm">
        <span className="font-semibold">Quote for an enquiry</span>
        <span className="rounded bg-sunken px-2 py-0.5 text-xs text-muted">Example, not a real booking</span>
      </figcaption>

      <dl className="divide-y divide-border px-4">
        {ROWS.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
            <dt className="text-muted">{label}</dt>
            <dd className="tabular text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="border-t border-border bg-sunken px-4 py-4 text-sm">
        <p className="text-xs text-muted">The message that opens in WhatsApp, ready for you to send</p>
        <p className="mt-2 whitespace-pre-line leading-relaxed">
          {`Hi Sam, thank you for your enquiry. Here is your quote from Seaside Guesthouse.

Garden Room, 2 guests
12 March 2027 to 14 March 2027 (2 nights)
Total: R 2 400,00
Deposit to confirm: R 1 200,00

See the details and book here:
[link to your booking page]

This quote is open until 8 March 2027. The room is not held until you book.`}
        </p>
      </div>
    </figure>
  );
}
