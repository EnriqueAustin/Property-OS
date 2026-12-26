import { addDays, daysBetween, todayIn, toYmd } from './dates';

describe('dates', () => {
  it('todayIn uses the property timezone', () => {
    const now = new Date('2026-03-01T23:30:00Z');
    expect(todayIn('Africa/Johannesburg', now)).toBe('2026-03-02');
    expect(todayIn('UTC', now)).toBe('2026-03-01');
    expect(todayIn('Not/AZone', now)).toBe('2026-03-02');
    expect(todayIn(undefined, now)).toBe('2026-03-02');
  });

  it('toYmd reads a pg local-midnight date without shifting a day', () => {
    expect(toYmd(new Date(2026, 2, 5))).toBe('2026-03-05');
    expect(toYmd('2026-03-05')).toBe('2026-03-05');
    expect(toYmd('2026-03-05T00:00:00.000Z')).toBe('2026-03-05');
    expect(() => toYmd('nope')).toThrow(RangeError);
  });

  it('addDays crosses month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('daysBetween counts whole days', () => {
    expect(daysBetween('2026-03-01', '2026-03-04')).toBe(3);
    expect(daysBetween('2026-03-04', '2026-03-01')).toBe(-3);
    expect(daysBetween(new Date(2026, 2, 1), '2026-03-02')).toBe(1);
  });
});
