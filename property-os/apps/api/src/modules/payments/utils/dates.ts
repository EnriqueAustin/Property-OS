export const DEFAULT_TIMEZONE = 'Africa/Johannesburg';

/** Calendar date (YYYY-MM-DD) in the given IANA timezone. */
export function todayInTz(timezone?: string | null, now: Date = new Date()): string {
  const tz = timezone || DEFAULT_TIMEZONE;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }
}
