import {
  isMonthFirst,
  parseDate,
  parseMoney,
  parseSource,
  parseStatus,
} from './field-parsers';

describe('parseDate', () => {
  it.each([
    ['2027-04-30', '2027-04-30'],
    ['2027/4/3', '2027-04-03'],
    ['30/04/2027', '2027-04-30'],
    ['3/4/2027', '2027-04-03'],
    ['2028-02-29', '2028-02-29'],
    ['2027-04-30 14:00', '2027-04-30'],
  ])('reads %s', (raw, ymd) => expect(parseDate(raw)).toEqual({ ymd }));

  it.each([
    '04/30/2027',
    '31/02/2027',
    '2027-02-29',
    '2027-13-01',
    '30/04/27',
    '30 April 2027',
    '46142',
    '0227-04-30',
  ])('refuses %s', (raw) => expect(parseDate(raw)).toHaveProperty('error'));

  it('refuses a date that could be read two ways once the file shows month-first dates', () => {
    expect(isMonthFirst('04/30/2027')).toBe(true);
    expect(isMonthFirst('30/04/2027')).toBe(false);
    expect(parseDate('03/04/2027', true)).toHaveProperty('error');
    expect(parseDate('04/04/2027', true)).toEqual({ ymd: '2027-04-04' });
    expect(parseDate('2027-04-03', true)).toEqual({ ymd: '2027-04-03' });
  });
});

describe('parseMoney', () => {
  it.each([
    ['R 1 234,50', 123450],
    ['R1\u00a0234,50', 123450],
    ['1,234.50', 123450],
    ['1.234,50', 123450],
    ['1234.5', 123450],
    ['1234', 123400],
    ['1,234', 123400],
    ['12,5', 1250],
    ['ZAR 1 234 567.89', 123456789],
    ['0', 0],
  ])('reads %s', (raw, cents) => expect(parseMoney(raw)).toBe(cents));

  it.each([
    '',
    'free',
    '-100',
    '1.234',
    '1,23,456',
    '12 34',
    '1.5.2',
    '$10',
    '1e5',
    '100000000',
  ])('refuses "%s"', (raw) => expect(parseMoney(raw)).toBeNull());
});

describe('statuses and sources', () => {
  it('reads the usual names and nothing else', () => {
    expect(
      [
        '',
        'Confirmed',
        'Checked in',
        'provisional',
        'cancelled',
        'constructor',
      ].map(parseStatus),
    ).toEqual(['confirmed', 'confirmed', 'checked_in', 'pending', null, null]);
    expect(
      [
        '',
        'Booking.com',
        'LekkeSlaap',
        'lekkeslaap.co.za',
        'Safari Now',
        'Walk-in',
        'Facebook',
      ].map(parseSource),
    ).toEqual([
      'manual',
      'booking_com',
      'lekkeslaap',
      'lekkeslaap',
      'safarinow',
      'walk_in',
      null,
    ]);
  });
});
