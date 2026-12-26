import { nightsBetween, todayYmd } from '../../lib/dates';

/** "Arrives tomorrow" style wording for a check-in date, with the date itself after it. */
export function arrivalInWords(checkIn: string, prefix = 'Arrives'): string {
  const days = nightsBetween(todayYmd(), checkIn.slice(0, 10));
  const date = new Date(`${checkIn.slice(0, 10)}T00:00:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
  if (days === 0) return `${prefix} today`;
  if (days === 1) return `${prefix} tomorrow, ${date}`;
  if (days > 1) return `${prefix} in ${days} days, ${date}`;
  const ago = -days;
  const past = prefix === 'Arrives' ? 'Arrived' : prefix;
  return `${past} ${ago === 1 ? 'yesterday' : `${ago} days ago`}, ${date}`;
}

export function daysUntil(ymd: string): number {
  return nightsBetween(todayYmd(), ymd.slice(0, 10));
}
