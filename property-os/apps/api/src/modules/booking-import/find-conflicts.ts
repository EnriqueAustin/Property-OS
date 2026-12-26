import { BookingSource } from '../bookings/entities/booking.entity';
import { CheckedRow, isReady } from './import-row';
import { sameText } from './read-rows';

export interface KnownBooking {
  reference_number: string;
  room_id: string;
  check_in: string;
  check_out: string;
  status: string;
  source: BookingSource;
  source_ref: string | null;
  internal_notes: string | null;
  guest_name: string;
  guest_email: string | null;
}

export interface TakenNight {
  room_id: string;
  date: string;
}

/** Bookings from these can also arrive by calendar feed, in any free room of the type. */
const FEED_SOURCES = [
  'booking_com',
  'airbnb',
  'expedia',
  'lekkeslaap',
  'safarinow',
];
const RELEASED = ['cancelled', 'no_show'];
const REFERENCE_NOTE = /^Previous reference: (.+), room (.+)$/gm;

export const referenceNote = (reference: string, room: string) =>
  `Previous reference: ${reference}, room ${room}`;

const showDate = (ymd: string) =>
  new Intl.DateTimeFormat('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${ymd}T00:00:00Z`));

interface Stay {
  room: string;
  from: string;
  to: string;
}
const overlaps = (a: Stay, b: Stay) =>
  a.room === b.room && a.from < b.to && b.from < a.to;

const stayOf = (row: CheckedRow): Stay | null =>
  row.roomId &&
  row.shown.checkIn &&
  row.shown.checkOut &&
  row.shown.checkIn < row.shown.checkOut
    ? { room: row.roomId, from: row.shown.checkIn, to: row.shown.checkOut }
    : null;

/**
 * A calendar feed takes over `source_ref` when it recognises an imported booking,
 * so the old reference in the notes and the stay itself are compared as well.
 */
function sameBookingFinder(known: KnownBooking[]) {
  const index = new Map<string, KnownBooking>();
  const stayKey = (
    room: string | null,
    from: string | null,
    to: string | null,
    guest: string,
  ) => ['stay', room, from, to, sameText(guest)].join('|');

  for (const b of known) {
    const keys = [
      b.source_ref ?? '',
      ...(b.internal_notes?.match(REFERENCE_NOTE) ?? []),
    ];
    for (const guest of [b.guest_name, b.guest_email]) {
      if (guest) keys.push(stayKey(b.room_id, b.check_in, b.check_out, guest));
    }
    for (const key of keys) index.set(key.toLowerCase(), b);
  }

  return ({
    shown,
    roomId,
    sourceRef,
  }: CheckedRow): KnownBooking | undefined => {
    const keys = [
      sourceRef,
      shown.reference && referenceNote(shown.reference, shown.room),
    ];
    for (const guest of [shown.guestName, shown.email]) {
      if (guest)
        keys.push(stayKey(roomId, shown.checkIn, shown.checkOut, guest));
    }
    const match = keys.find((key) => key && index.has(key.toLowerCase()));
    return match ? index.get(match.toLowerCase()) : undefined;
  };
}

/** Adds an error to every row that cannot go in beside the existing bookings or the other rows. */
export function findConflicts(
  rows: CheckedRow[],
  known: KnownBooking[],
  takenNights: TakenNight[],
): void {
  const findSameBooking = sameBookingFinder(known);
  const active = known.filter((b) => !RELEASED.includes(b.status));
  const taken = new Map<string, string[]>();
  for (const { room_id, date } of takenNights)
    taken.set(room_id, [...(taken.get(room_id) ?? []), date]);

  const placed: { row: CheckedRow; stay: Stay }[] = [];
  for (const row of rows) {
    const fail = (code: string, message: string) =>
      void row.shown.errors.push({ code, message });
    const same = findSameBooking(row);
    if (same) {
      const cancelled = RELEASED.includes(same.status)
        ? ', which was cancelled'
        : '';
      fail(
        'already_imported',
        `This booking is already here as ${same.reference_number}${cancelled}.`,
      );
      continue;
    }
    const stay = stayOf(row);
    if (!stay || row.shown.errors.some((e) => e.code === 'past_stay')) continue;
    placed.push({ row, stay });

    const clash = active.find((b) =>
      overlaps(stay, { room: b.room_id, from: b.check_in, to: b.check_out }),
    );
    if (clash) {
      fail(
        'clash',
        `${row.shown.room} is already taken by booking ${clash.reference_number} (${showDate(clash.check_in)} to ${showDate(clash.check_out)}).`,
      );
      continue;
    }
    const blocked = taken
      .get(stay.room)
      ?.find((date) => date >= stay.from && date < stay.to);
    if (!blocked) warnAboutFeedBooking(row, active);
    if (blocked)
      fail('blocked', `${row.shown.room} is blocked on ${showDate(blocked)}.`);
  }

  for (const { row, stay } of placed) {
    const others = placed.filter(
      (other) => other.row !== row && overlaps(stay, other.stay),
    );
    if (others.length) {
      row.shown.errors.push({
        code: 'clash_in_file',
        message: `${row.shown.room} is also booked for these dates on line ${others.map((o) => o.row.shown.line).join(', ')} of the file.`,
      });
    }
  }
  flagRepeatedReferences(rows);
}

function warnAboutFeedBooking(
  { shown }: CheckedRow,
  active: KnownBooking[],
): void {
  if (!FEED_SOURCES.includes(shown.source)) return;
  const other = active.find(
    (b) =>
      b.source === shown.source &&
      b.check_in === shown.checkIn &&
      b.check_out === shown.checkOut &&
      !b.source_ref?.startsWith('import:'),
  );
  if (!other) return;
  shown.warnings.push({
    code: 'maybe_duplicate',
    message: `Booking ${other.reference_number}, in another room, has the same dates and source. Check that it is not this one.`,
  });
}

function flagRepeatedReferences(rows: CheckedRow[]): void {
  const seen = new Map<string, number>();
  for (const row of rows.filter((r) => r.sourceRef && isReady(r))) {
    const earlier = seen.get(row.sourceRef!);
    if (earlier === undefined) seen.set(row.sourceRef!, row.shown.line);
    else {
      row.shown.errors.push({
        code: 'repeated_reference',
        message: `Line ${earlier} has the same reference and room. Give each stay its own reference.`,
      });
    }
  }
}
