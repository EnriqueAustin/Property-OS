/**
 * Mask a sensitive identifier so only the last four characters survive,
 * e.g. `9001015009087` -> `*********9087`. Staff APIs return this form
 * everywhere; the full value is only available through the audited reveal
 * endpoint (UAT T07-F1).
 */
export function maskIdNumber(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value);
  if (s.length <= 4) return '*'.repeat(s.length);
  return '*'.repeat(s.length - 4) + s.slice(-4);
}

/** Return a shallow copy of a guest-like object with id_number masked. */
export function withMaskedIdNumber<T extends { id_number?: any }>(guest: T): T {
  if (!guest) return guest;
  return { ...guest, id_number: maskIdNumber(guest.id_number) };
}

/**
 * Mask the embedded guest's id_number on a booking-like object (B4).
 * Returns a shallow copy; the input entity is never mutated, so it is safe to
 * call on entities that are later saved.
 */
export function withMaskedBookingGuest<T>(booking: T): T {
  if (!booking || typeof booking !== 'object') return booking;
  const b: any = booking;
  if (!b.guest || typeof b.guest !== 'object') return booking;
  return { ...b, guest: withMaskedIdNumber(b.guest) };
}

/**
 * Mask guest id_numbers in any booking response shape: a booking, an array of
 * bookings, `{ data: [...] }` (paginated lists) or `{ bookings: [...] }`
 * (group/public multi-room responses). Other values pass through unchanged.
 */
export function maskBookingResponse<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => withMaskedBookingGuest(v)) as any;
  if (!value || typeof value !== 'object') return value;
  let out: any = withMaskedBookingGuest(value);
  if (Array.isArray(out.data)) out = { ...out, data: out.data.map((v: any) => withMaskedBookingGuest(v)) };
  if (Array.isArray(out.bookings)) {
    out = { ...out, bookings: out.bookings.map((v: any) => withMaskedBookingGuest(v)) };
  }
  return out;
}

/**
 * Neutralise CSV formula injection: cells starting with = + - @ (or tab/CR)
 * are prefixed with a single quote so spreadsheets treat them as text.
 */
export function csvSafe(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** Escape LIKE/ILIKE wildcards so user search text is matched literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\%_]/g, (c) => `\${c}`);
}
