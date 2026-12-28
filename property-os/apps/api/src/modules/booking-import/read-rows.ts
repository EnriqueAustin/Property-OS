import { isEmail } from 'class-validator';
import { createHash } from 'crypto';
import { addDays, daysBetween } from '../../common/dates';
import {
  BookingSource,
  BookingStatus,
} from '../bookings/entities/booking.entity';
import { RawRow } from './columns';
import {
  isMonthFirst,
  parseDate,
  parseMoney,
  parseSource,
  parseStatus,
} from './field-parsers';
import { CheckedRow, Finding, ImportRow } from './import-row';
import { EXAMPLE_REFERENCE } from './template';

export interface ImportRoom {
  id: string;
  name: string;
  room_type_id: string;
  max_occupancy: number | null;
}

type Report = (code: string, message: string) => void;

const MAX_NIGHTS = 366;
const MAX_YEARS_AHEAD = 5;
const MAX_NAMES_LISTED = 30;
const NO_VALUE = /^(?:-+|n\/?a|none|null|unknown)$/i;

export const sameText = (text: string) =>
  text.trim().replace(/\s+/g, ' ').toLowerCase();
const orBlank = (value: string) => (NO_VALUE.test(value) ? '' : value);

function splitName(raw: RawRow): { firstName: string; lastName: string } {
  if (raw.first_name || raw.last_name)
    return { firstName: raw.first_name, lastName: raw.last_name };
  const name = raw.guest_name.replace(/\s+/g, ' ');
  const comma = /^([^,]+), ?([^,]+)$/.exec(name);
  if (comma) return { firstName: comma[2], lastName: comma[1] };
  const cut = name.lastIndexOf(' ');
  return cut < 0
    ? { firstName: name, lastName: '' }
    : { firstName: name.slice(0, cut), lastName: name.slice(cut + 1) };
}

function findRoom(
  wanted: string,
  rooms: ImportRoom[],
  fail: Report,
): ImportRoom | null {
  const matches = rooms.filter(
    (room) => sameText(room.name) === sameText(wanted),
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    fail(
      'ambiguous_room',
      `More than one room is called "${wanted}". Give them different names first.`,
    );
    return null;
  }
  const names =
    rooms
      .slice(0, MAX_NAMES_LISTED)
      .map((room) => room.name)
      .join(', ') || 'none yet';
  const more =
    rooms.length > MAX_NAMES_LISTED
      ? ` and ${rooms.length - MAX_NAMES_LISTED} more`
      : '';
  const problem = wanted
    ? `There is no room called "${wanted.slice(0, 100)}".`
    : 'The room is missing.';
  fail('unknown_room', `${problem} Your rooms: ${names}${more}.`);
  return null;
}

function readStay(
  raw: RawRow,
  today: string,
  monthFirst: boolean,
  fail: Report,
  warn: Report,
) {
  const readDate = (value: string, label: string) => {
    const date = value
      ? parseDate(value, monthFirst)
      : { error: 'it is missing.' };
    if ('ymd' in date) return date.ymd;
    fail('bad_date', `${label} date: ${date.error}`);
    return null;
  };
  const checkIn = readDate(raw.check_in, 'Arrival');
  const checkOut = readDate(raw.check_out, 'Departure');
  if (!checkIn || !checkOut) return { checkIn, checkOut, nights: null };

  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1)
    fail('bad_date', 'The departure date must be after the arrival date.');
  else if (checkOut <= today)
    fail('past_stay', 'This stay has already ended, so it is not imported.');
  else if (nights > MAX_NIGHTS)
    fail('bad_date', `This stay is ${nights} nights long. Check the dates.`);
  else if (checkIn > addDays(today, MAX_YEARS_AHEAD * 365)) {
    fail(
      'bad_date',
      `This stay is more than ${MAX_YEARS_AHEAD} years away. Check the dates.`,
    );
  } else if (checkIn < today)
    warn('already_started', 'This stay has already started.');
  return { checkIn, checkOut, nights };
}

function readContact(raw: RawRow, warn: Report) {
  let email: string | null = orBlank(raw.email) || null;
  if (!email) {
    warn('no_email', 'No email address, so this guest will not get emails.');
  } else if (!isEmail(email) || email.length > 255) {
    warn(
      'bad_email',
      `"${email.slice(0, 60)}" is not an email address, so it is left out.`,
    );
    email = null;
  }
  let phone: string | null = orBlank(raw.phone) || null;
  if (phone && !/^\+?[\d\s()/-]{5,19}$/.test(phone)) {
    warn(
      'bad_phone',
      `"${phone.slice(0, 60)}" is not a phone number, so it is left out.`,
    );
    phone = null;
  }
  return { email, phone };
}

function readMoney(raw: RawRow, fail: Report) {
  const amount = (value: string, label: string) => {
    const cents = parseMoney(value);
    if (cents === null)
      fail(
        'bad_amount',
        `${label}: "${value.slice(0, 40)}" is not a clear amount. Use 1234.50.`,
      );
    return cents;
  };
  let total: number | null = null;
  if (raw.total) total = amount(raw.total, 'Total');
  else fail('bad_amount', 'The total is missing.');
  const paid = orBlank(raw.paid) ? amount(raw.paid, 'Paid') : 0;
  if (total !== null && paid !== null && paid > total) {
    fail('overpaid', 'The amount paid is more than the total.');
  }
  return { total, paid };
}

function readStatusAndSource(
  raw: RawRow,
  notStarted: boolean,
  fail: Report,
  warn: Report,
) {
  const status = parseStatus(raw.status);
  if (!status) {
    fail(
      'bad_status',
      `Bookings with the status "${raw.status.slice(0, 40)}" are not imported. Use confirmed, pending or checked_in.`,
    );
  } else if (status === BookingStatus.CHECKED_IN && notStarted) {
    fail(
      'bad_status',
      'This guest cannot be checked in yet: the stay has not started.',
    );
  }
  let source = parseSource(raw.source);
  if (!source) {
    warn(
      'unknown_source',
      `We don't know the source "${raw.source.slice(0, 40)}", so it is saved as "Entered by hand".`,
    );
    source = BookingSource.MANUAL;
  } else if (
    source === BookingSource.DIRECT &&
    status === BookingStatus.PENDING
  ) {
    // The unpaid-hold timer cancels pending direct bookings.
    source = BookingSource.MANUAL;
    warn(
      'source_changed',
      'Saved as "Entered by hand" so that it is not cancelled for being unpaid.',
    );
  }
  return { status, source };
}

/** Stays the same however often a file is uploaded, so a booking is brought in once. */
function sourceRefOf(row: ImportRow, roomId: string | null): string | null {
  if (!roomId) return null;
  if (row.reference) return `import:${row.reference.toLowerCase()}:${roomId}`;
  if (!row.checkIn || !row.checkOut) return null;
  const parts = [
    roomId,
    row.checkIn,
    row.checkOut,
    sameText(row.guestName),
    row.email?.toLowerCase() ?? '',
  ];
  return `import:row:${createHash('sha256').update(parts.join('|')).digest('hex')}`;
}

function readRow(
  raw: RawRow,
  rooms: ImportRoom[],
  today: string,
  monthFirst: boolean,
): CheckedRow {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const fail: Report = (code, message) => void errors.push({ code, message });
  const warn: Report = (code, message) => void warnings.push({ code, message });

  if (raw.misaligned) {
    fail(
      'extra_cells',
      'This row has more values than there are columns. Put quotes around any value that contains a comma.',
    );
  }
  const room = findRoom(raw.room, rooms, fail);
  const stay = readStay(raw, today, monthFirst, fail, warn);

  const { firstName, lastName } = splitName(raw);
  const guestName = `${firstName} ${lastName}`.trim();
  if (!guestName) fail('no_guest', 'The guest name is missing.');
  if (firstName.length > 100 || lastName.length > 100)
    fail('no_guest', 'The guest name is too long.');
  const contact = readContact(raw, warn);

  let guests = raw.guests ? Number(raw.guests) : 1;
  if (!Number.isInteger(guests) || guests < 1 || guests > 100) {
    fail(
      'bad_guests',
      `"${raw.guests.slice(0, 40)}" is not a number of guests.`,
    );
    guests = 1;
  } else if (room?.max_occupancy && guests > room.max_occupancy) {
    warn(
      'over_occupancy',
      `${guests} guests, but ${room.name} sleeps ${room.max_occupancy}.`,
    );
  }

  const cents = readMoney(raw, fail);
  const { status, source } = readStatusAndSource(
    raw,
    !!stay.checkIn && stay.checkIn > today,
    fail,
    warn,
  );
  const reference = orBlank(raw.reference) || null;
  if (reference === EXAMPLE_REFERENCE)
    fail('example_row', 'This is the example row from the template.');
  if (reference && reference.length > 100)
    fail('too_long', 'The reference is longer than 100 characters.');
  if (raw.notes.length > 5000)
    fail('too_long', 'The notes are longer than 5000 characters.');

  const shown: ImportRow = {
    line: raw.line,
    room: room?.name ?? raw.room,
    ...stay,
    guestName,
    ...contact,
    guests,
    total: cents.total === null ? null : cents.total / 100,
    paid: cents.paid === null ? null : cents.paid / 100,
    status,
    source,
    reference,
    notes: raw.notes || null,
    errors,
    warnings,
  };
  return {
    shown,
    firstName,
    lastName,
    roomId: room?.id ?? null,
    totalCents: cents.total ?? 0,
    paidCents: cents.paid ?? 0,
    sourceRef: sourceRefOf(shown, room?.id ?? null),
  };
}

/** Everything that can be judged from the file, the room list and today's date. */
export function readRows(
  raws: RawRow[],
  rooms: ImportRoom[],
  today: string,
): CheckedRow[] {
  const monthFirst = raws.some(
    (raw) => isMonthFirst(raw.check_in) || isMonthFirst(raw.check_out),
  );
  return raws.map((raw) => readRow(raw, rooms, today, monthFirst));
}
