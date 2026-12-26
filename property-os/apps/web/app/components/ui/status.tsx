import { cx } from './cx';

export type Tone = 'neutral' | 'attention' | 'positive' | 'critical' | 'info';

const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  attention: 'bg-attention-soft text-attention-ink',
  positive: 'bg-positive-soft text-positive',
  critical: 'bg-critical-soft text-critical',
  info: 'bg-info-soft text-info',
};

const KNOWN: Record<string, [string, Tone]> = {
  pending: ['Awaiting deposit', 'attention'],
  confirmed: ['Confirmed', 'positive'],
  checked_in: ['In house', 'info'],
  checked_out: ['Checked out', 'neutral'],
  cancelled: ['Cancelled', 'critical'],
  no_show: ['No-show', 'critical'],
  new: ['New', 'attention'],
  quoted: ['Quoted', 'info'],
  accepted: ['Accepted', 'attention'],
  booked: ['Booked', 'positive'],
  lost: ['Lost', 'neutral'],
};

interface StatusProps {
  /** A booking or enquiry status, or any key when `label` is given. */
  value: string;
  label?: string;
  tone?: Tone;
  className?: string;
}

export function Status({ value, label, tone, className }: StatusProps) {
  const known = KNOWN[value];
  const text = label ?? known?.[0] ?? value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return (
    <span className={cx('inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium', TONES[tone ?? known?.[1] ?? 'neutral'], className)}>
      {text}
    </span>
  );
}
