import { EnquiryStatus } from './entities/enquiry.entity';
import { QuoteStatus } from './entities/enquiry-quote.entity';
import { quoteState } from './quote-state';
import {
  QuoteText,
  formatMoney,
  quoteWhatsappMessage,
  startOfDay,
  whatsappNumber,
  whatsappUrl,
} from './quote-text';

describe('whatsappNumber', () => {
  it.each([
    ['082 123 4567', '27821234567'],
    ['(082) 123-4567', '27821234567'],
    ['821234567', '27821234567'],
    ['+27 82 123 4567', '27821234567'],
    ['+27 (0)82 123 4567', '27821234567'],
    ['0027821234567', '27821234567'],
    ['27821234567', '27821234567'],
    ['+44 7911 123456', '447911123456'],
    ['0044 7911 123456', '447911123456'],
    ['082 123', null],
    ['', null],
    [null, null],
  ])('%p becomes %p', (input, expected) =>
    expect(whatsappNumber(input)).toBe(expected),
  );

  it('opens the contact picker without a number', () => {
    expect(whatsappUrl(null, 'Hi & bye')).toBe(
      'https://wa.me/?text=Hi%20%26%20bye',
    );
  });
});

describe('quote text', () => {
  const text: QuoteText = {
    guestName: 'Thandi',
    propertyName: 'Seaside',
    roomName: 'Garden Room',
    guestCount: 2,
    checkIn: '3 January 2027',
    checkOut: '4 January 2027',
    nights: 1,
    total: formatMoney(1234.5, 'ZAR'),
    tourismLevy: null,
    deposit: null,
    note: null,
    expires: '1 January 2027 at 14:00',
    link: 'https://example.com/quote/abc',
  };

  it('leaves out what does not apply', () => {
    const message = quoteWhatsappMessage(text);
    expect(message).toContain('2 guests');
    expect(message).toContain('(1 night)');
    expect(message).toMatch(/Total: R ?1 234,50/);
    expect(message).not.toMatch(/deposit|levy|null/i);
  });

  it('starts the day at the property, not in UTC', () => {
    expect(startOfDay('2027-01-03', 'Africa/Johannesburg').toISOString()).toBe(
      '2027-01-02T22:00:00.000Z',
    );
    expect(startOfDay('2027-01-03', 'Not/AZone').toISOString()).toBe(
      '2027-01-02T22:00:00.000Z',
    );
  });
});

describe('quoteState', () => {
  const quote = (over = {}) => ({
    status: QuoteStatus.SENT,
    expires_at: new Date(Date.now() + 60_000),
    ...over,
  });
  const accepted = quote({ status: QuoteStatus.ACCEPTED });
  const lapsed = {
    status: 'cancelled',
    cancellation_reason: 'Auto-cancelled: no payment received',
  };

  it.each([
    ['open', quote(), EnquiryStatus.QUOTED, null],
    ['expired', quote({ expires_at: new Date() }), EnquiryStatus.QUOTED, null],
    ['withdrawn', quote(), EnquiryStatus.LOST, null],
    [
      'withdrawn',
      quote({ status: QuoteStatus.WITHDRAWN }),
      EnquiryStatus.QUOTED,
      null,
    ],
    [
      'replaced',
      quote({ status: QuoteStatus.REPLACED }),
      EnquiryStatus.QUOTED,
      null,
    ],
    ['accepted', accepted, EnquiryStatus.ACCEPTED, { status: 'pending' }],
    [
      'accepted',
      accepted,
      EnquiryStatus.BOOKED,
      { status: 'cancelled', cancellation_reason: 'Guest' },
    ],
    ['open', accepted, EnquiryStatus.ACCEPTED, lapsed],
  ])('is %s', (expected, q, status, booking) => {
    expect(quoteState(q, status, booking)).toBe(expected);
  });
});
