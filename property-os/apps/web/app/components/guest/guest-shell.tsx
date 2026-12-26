import { photoUrl } from '../../lib/api-url';
import type { ReactNode } from 'react';
import { MapPin, Star } from 'lucide-react';
import { cx } from '../ui';

export interface ShellProperty {
  name: string;
  location?: string | null;
  coverImage?: string | null;
  rating?: { average: number; count: number } | null;
}

interface GuestShellProps {
  property?: ShellProperty | null;
  /** Page heading while the property is not known yet. */
  fallbackTitle?: string;
  children: ReactNode;
}

/** The property leads on every guest page: its photo, name and place. Property OS stays in the footer. */
export function GuestShell({ property, fallbackTitle = 'Your booking', children }: GuestShellProps) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-border bg-surface">
        {property?.coverImage && (
          // eslint-disable-next-line @next/next/no-img-element -- owner-supplied photo URLs from any host
          <img src={photoUrl(property.coverImage)} alt="" className="h-40 w-full object-cover sm:h-56" />
        )}
        <div className={cx('mx-auto max-w-2xl px-4 py-4', !property && 'py-5')}>
          <h1 className="text-2xl font-semibold">{property?.name ?? fallbackTitle}</h1>
          {(property?.location || property?.rating) && (
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
              {property.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={14} aria-hidden /> {property.location}
                </span>
              )}
              {property.rating && (
                <span className="inline-flex items-center gap-1.5">
                  <Star size={14} className="fill-attention text-attention" aria-hidden />
                  {property.rating.average.toFixed(1)} from {property.rating.count} review{property.rating.count === 1 ? '' : 's'}
                </span>
              )}
            </p>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-5 pb-16">{children}</main>
      <footer className="mx-auto max-w-2xl px-4 pb-8 text-xs text-muted">
        Bookings for {property?.name ?? 'this property'} are handled with Property OS.
      </footer>
    </div>
  );
}
