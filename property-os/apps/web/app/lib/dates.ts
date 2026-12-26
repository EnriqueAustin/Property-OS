const PROPERTY_TZ = 'Africa/Johannesburg';

/** Calendar dates are plain `YYYY-MM-DD` strings; UTC maths here never crosses a timezone. */
export function todayYmd(timeZone: string = PROPERTY_TZ): string {
  return new Date().toLocaleDateString('en-CA', { timeZone });
}

export function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function monthStart(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

export function monthEnd(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
