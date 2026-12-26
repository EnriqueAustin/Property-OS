import { DEFAULT_TIMEZONE } from '../../common/dates';

/** Digits for a wa.me link, reading a local number as South African. Null when it can't be a phone number. */
export function whatsappNumber(
  phone: string | null | undefined,
): string | null {
  if (!phone) return null;
  const isInternational = phone.trim().startsWith('+');
  let digits = phone.replace(/\D/g, '');
  if (!isInternational) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.startsWith('0')) digits = `27${digits.slice(1)}`;
    else if (digits.length === 9) digits = `27${digits}`;
  }
  // People often write +27 (0)82 ...
  if (digits.startsWith('270')) digits = `27${digits.slice(3)}`;
  if (digits.startsWith('27') && digits.length !== 11) return null;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** With no usable number, WhatsApp opens its own contact picker. */
export const whatsappUrl = (
  phone: string | null | undefined,
  message: string,
): string =>
  `https://wa.me/${whatsappNumber(phone) ?? ''}?text=${encodeURIComponent(message)}`;

export const formatMoney = (amount: number, currency: string): string =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency })
    .format(amount)
    .replace(/\s/g, ' ');

export const formatDay = (ymd: string): string =>
  new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${ymd}T00:00:00Z`));

function validZone(timezone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat('en', {
      timeZone: timezone || DEFAULT_TIMEZONE,
    }).resolvedOptions().timeZone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export const formatMoment = (at: Date, timezone?: string | null): string =>
  new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: validZone(timezone),
  }).format(at);

/** The moment a calendar day begins at the property. */
export function startOfDay(ymd: string, timezone?: string | null): Date {
  const utc = Date.parse(`${ymd}T00:00:00Z`);
  const wallClock = new Date(utc).toLocaleString('en-US', {
    timeZone: validZone(timezone),
  });
  return new Date(2 * utc - Date.parse(`${wallClock} UTC`));
}

export interface QuoteText {
  guestName: string;
  propertyName: string;
  roomName: string;
  guestCount: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  total: string;
  tourismLevy: string | null;
  deposit: string | null;
  note: string | null;
  expires: string;
  link: string;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function quoteWhatsappMessage(q: QuoteText): string {
  return [
    `Hi ${q.guestName}, thank you for your enquiry. Here is your quote from ${q.propertyName}.`,
    [
      `${q.roomName}, ${plural(q.guestCount, 'guest')}`,
      `${q.checkIn} to ${q.checkOut} (${plural(q.nights, 'night')})`,
      `Total: ${q.total}`,
      q.tourismLevy && `Plus tourism levy: ${q.tourismLevy}`,
      q.deposit && `Deposit to confirm: ${q.deposit}`,
    ]
      .filter(Boolean)
      .join('\n'),
    q.note,
    `See the details and book here:\n${q.link}`,
    `This quote is open until ${q.expires}. The room is not held until you book.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
