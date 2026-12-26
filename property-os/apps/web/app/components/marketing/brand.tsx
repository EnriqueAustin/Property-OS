import Link from 'next/link';
import { cx } from '../ui/cx';

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path d="M7 17.5 16 9l9 8.5" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="stroke-on-primary" />
      <circle cx="16" cy="21.5" r="2.4" className="fill-attention" />
    </svg>
  );
}

export function Wordmark({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cx('inline-flex min-h-11 items-center gap-2.5 text-base font-semibold text-ink', className)}>
      <BrandMark />
      Property OS
    </Link>
  );
}
