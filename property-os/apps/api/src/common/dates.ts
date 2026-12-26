export const DEFAULT_TIMEZONE = 'Africa/Johannesburg';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Calendar date (YYYY-MM-DD) in an IANA timezone; falls back to Johannesburg if the zone is invalid. */
export function todayIn(timezone: string | null | undefined = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  try {
    return format(timezone || DEFAULT_TIMEZONE);
  } catch {
    return format(DEFAULT_TIMEZONE);
  }
}

/** Normalises a date-only value to YYYY-MM-DD. */
export function toYmd(value: string | Date): string {
  if (value instanceof Date) {
    // pg parses a Postgres `date` as local midnight, so read local parts; toISOString shifts it back a day east of UTC.
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const head = String(value).slice(0, 10);
  if (!YMD.test(head)) throw new RangeError(`Not a date: ${String(value)}`);
  return head;
}

function utcMs(ymd: string): number {
  const [y, m, d] = toYmd(ymd).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(ymd: string, n: number): string {
  return new Date(utcMs(ymd) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string | Date, to: string | Date): number {
  return Math.round((utcMs(toYmd(to)) - utcMs(toYmd(from))) / DAY_MS);
}
