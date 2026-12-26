import { safeUrl } from './safe-url';

describe('safeUrl', () => {
  it('hides link keys and keeps the rest of the address', () => {
    expect(safeUrl('/api/public/quotes/abc123/accept')).toBe('/api/public/quotes/[REDACTED]/accept');
    expect(safeUrl('/api/popia/erasure/confirm?token=abc&x=1')).toBe('/api/popia/erasure/confirm?token=[REDACTED]&x=1');
    expect(safeUrl('/api/properties/1/bookings?page=2')).toBe('/api/properties/1/bookings?page=2');
    expect(safeUrl(undefined)).toBeUndefined();
  });
});
