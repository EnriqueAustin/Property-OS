/** Money helpers: all arithmetic is done in integer cents to avoid float noise. */
export const toCents = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + Math.sign(n) * 1e-7);
};

export const fromCents = (c: number): number => Math.round(c) / 100;

export const round2 = (v: number): number => fromCents(toCents(v));

/** VAT portion of a VAT-inclusive (gross) amount: gross * rate / (100 + rate). */
export function vatFromGrossCents(grossCents: number, ratePct: number): number {
  return Math.round((grossCents * ratePct) / (100 + ratePct));
}
