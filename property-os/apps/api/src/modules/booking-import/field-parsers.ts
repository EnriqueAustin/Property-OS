import {
  BookingSource,
  BookingStatus,
} from '../bookings/entities/booking.entity';

export type DateResult = { ymd: string } | { error: string };

const DATE_HELP = 'Use 2027-04-30 or 30/04/2027.';
const TIME = String.raw`(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?`;
const YEAR_FIRST = new RegExp(
  String.raw`^(\d{4})([-/])(\d{1,2})\2(\d{1,2})${TIME}$`,
);
const DAY_FIRST = new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4})${TIME}$`);

function toRealDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    year >= 2000 &&
    year < 2100 &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return real ? date.toISOString().slice(0, 10) : null;
}

/** True for a date such as 04/30/2027, which can only have been written month first. */
export function isMonthFirst(raw: string): boolean {
  const match = DAY_FIRST.exec(raw);
  return (
    !!match &&
    Number(match[2]) > 12 &&
    Number(match[1]) >= 1 &&
    Number(match[1]) <= 12
  );
}

/**
 * `monthFirstFile`: another date in the same file is written month first, so
 * 03/04/2027 could mean either day and is refused.
 */
export function parseDate(raw: string, monthFirstFile = false): DateResult {
  const iso = YEAR_FIRST.exec(raw);
  const local = iso ? null : DAY_FIRST.exec(raw);
  if (!iso && !local)
    return { error: `"${raw}" is not a date we can read. ${DATE_HELP}` };
  if (local && monthFirstFile && local[1] !== local[2]) {
    return {
      error: `"${raw}" may be written month first, like other dates in this file. ${DATE_HELP}`,
    };
  }
  const ymd = iso
    ? toRealDate(Number(iso[1]), Number(iso[3]), Number(iso[4]))
    : toRealDate(Number(local![3]), Number(local![2]), Number(local![1]));
  return ymd ? { ymd } : { error: `"${raw}" is not a real date. ${DATE_HELP}` };
}

const MONEY_FORMS = [
  /^(\d+)(?:[.,](\d{1,2}))?$/,
  /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/,
  /^(\d{1,3}(?: \d{3})+)(?:[.,](\d{1,2}))?$/,
  // Dots only group thousands when cents follow: "1.234" alone could be read two ways.
  /^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/,
];
/** The largest amount the decimal(10,2) columns hold. */
const MAX_CENTS = 9_999_999_999;

/** Cents, or null when the text is not one clear amount. */
export function parseMoney(raw: string): number | null {
  const text = raw
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim()
    .replace(/^(?:ZAR|R) ?/i, '')
    .replace(/ ?ZAR$/i, '');
  for (const form of MONEY_FORMS) {
    const match = form.exec(text);
    if (!match) continue;
    const cents =
      Number(match[1].replace(/\D/g, '')) * 100 +
      Number((match[2] ?? '').padEnd(2, '0'));
    return cents <= MAX_CENTS ? cents : null;
  }
  return null;
}

const letters = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');

const STATUSES: Record<string, BookingStatus> = {
  '': BookingStatus.CONFIRMED,
  confirmed: BookingStatus.CONFIRMED,
  booked: BookingStatus.CONFIRMED,
  checkedin: BookingStatus.CHECKED_IN,
  inhouse: BookingStatus.CHECKED_IN,
  pending: BookingStatus.PENDING,
  provisional: BookingStatus.PENDING,
  tentative: BookingStatus.PENDING,
  unconfirmed: BookingStatus.PENDING,
};

export const parseStatus = (raw: string): BookingStatus | null =>
  Object.hasOwn(STATUSES, letters(raw)) ? STATUSES[letters(raw)] : null;

const SOURCES: Record<string, BookingSource> = {
  '': BookingSource.MANUAL,
  manual: BookingSource.MANUAL,
  direct: BookingSource.DIRECT,
  website: BookingSource.DIRECT,
  online: BookingSource.DIRECT,
  booking: BookingSource.BOOKING_COM,
  bookingcom: BookingSource.BOOKING_COM,
  airbnb: BookingSource.AIRBNB,
  expedia: BookingSource.EXPEDIA,
  lekkeslaap: BookingSource.LEKKESLAAP,
  lekkerslaap: BookingSource.LEKKESLAAP,
  safarinow: BookingSource.SAFARINOW,
  walkin: BookingSource.WALK_IN,
  phone: BookingSource.PHONE,
  telephone: BookingSource.PHONE,
};

/** Null for a name we don't know. */
export const parseSource = (raw: string): BookingSource | null => {
  const key = letters(raw).replace(
    /(?<=airbnb|expedia|lekkeslaap|safarinow)(com|coza)$/,
    '',
  );
  return Object.hasOwn(SOURCES, key) ? SOURCES[key] : null;
};
