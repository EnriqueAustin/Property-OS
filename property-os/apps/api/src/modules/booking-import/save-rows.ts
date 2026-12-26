import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { generateBookingReference } from '../bookings/booking-reference';
import { Booking } from '../bookings/entities/booking.entity';
import { Guest } from '../bookings/entities/guest.entity';
import {
  Payment,
  PaymentProvider,
  PaymentStatus,
  PaymentType,
} from '../payments/entities/payment.entity';
import { referenceNote } from './find-conflicts';
import { CheckedRow, ImportResult } from './import-row';
import { sameText } from './read-rows';

const PAID_NOTE = 'Imported: paid before moving to PropertyOS';

interface KnownGuest {
  id: string;
  name: string;
  phone: string | null;
}

/** Oldest guest first, so a property with duplicates always gets the same one. */
export async function findGuestsByEmail(
  manager: EntityManager,
  propertyId: string,
  rows: CheckedRow[],
): Promise<Map<string, KnownGuest>> {
  const emails = [
    ...new Set(rows.flatMap(({ shown }) => shown.email?.toLowerCase() ?? [])),
  ];
  const found: (KnownGuest & { email: string })[] = await manager.query(
    `SELECT DISTINCT ON (LOWER(email)) id, LOWER(email) AS email, phone,
            CONCAT_WS(' ', first_name, last_name) AS name
       FROM guests
      WHERE property_id = $1 AND LOWER(email) = ANY($2)
      ORDER BY LOWER(email), created_at, id`,
    [propertyId, emails],
  );
  return new Map(found.map(({ email, ...guest }) => [email, guest]));
}

/** Returns the guest id for each row, in order. */
async function saveGuests(
  manager: EntityManager,
  propertyId: string,
  rows: CheckedRow[],
) {
  const byEmail = await findGuestsByEmail(manager, propertyId, rows);
  const created: Partial<Guest>[] = [];
  const ids: string[] = [];
  for (const { shown, firstName, lastName } of rows) {
    const known = shown.email
      ? byEmail.get(shown.email.toLowerCase())
      : undefined;
    if (known) {
      if (shown.phone && !known.phone) {
        await manager.update(
          Guest,
          { id: known.id, property_id: propertyId },
          { phone: shown.phone },
        );
        known.phone = shown.phone;
      }
      ids.push(known.id);
      continue;
    }
    const guest = {
      id: randomUUID(),
      property_id: propertyId,
      first_name: firstName,
      last_name: lastName,
      email: shown.email ?? undefined,
      phone: shown.phone ?? undefined,
    };
    created.push(guest);
    ids.push(guest.id);
    if (shown.email)
      byEmail.set(shown.email.toLowerCase(), {
        id: guest.id,
        name: shown.guestName,
        phone: shown.phone,
      });
  }
  if (created.length) await manager.insert(Guest, created);
  return ids;
}

const STAYS = `unnest($1::uuid[], $2::date[], $3::date[]) AS s(room_id, check_in, check_out)`;

/** Locks every night of the stays, creating the ones the calendar does not reach yet. */
async function lockNights(
  manager: EntityManager,
  stays: string[][],
): Promise<void> {
  await manager.query(
    `INSERT INTO room_availability (room_id, date, status)
     SELECT s.room_id, d::date, 'available'
       FROM ${STAYS}
      CROSS JOIN LATERAL generate_series(s.check_in, s.check_out - 1, interval '1 day') AS d
      ORDER BY 1, 2
     ON CONFLICT (room_id, date) DO NOTHING`,
    stays,
  );
  const nights: { status: string }[] = await manager.query(
    `SELECT a.status FROM room_availability a
       JOIN ${STAYS} ON a.room_id = s.room_id AND a.date >= s.check_in AND a.date < s.check_out
      ORDER BY a.room_id, a.date
        FOR UPDATE OF a`,
    stays,
  );
  if (nights.some((night) => night.status !== 'available')) {
    throw new ConflictException(
      'A room in this file was booked or blocked just now. Check the file again.',
    );
  }
}

/** Saves rows that have passed every check. Call inside the transaction that checked them. */
export async function saveRows(
  manager: EntityManager,
  propertyId: string,
  rows: CheckedRow[],
): Promise<ImportResult['imported']> {
  const stays = [
    rows.map((row) => row.roomId!),
    rows.map((row) => row.shown.checkIn!),
    rows.map((row) => row.shown.checkOut!),
  ];
  await lockNights(manager, stays);
  const guestIds = await saveGuests(manager, propertyId, rows);

  const bookings: Partial<Booking>[] = [];
  const payments: Partial<Payment>[] = [];
  const imported: ImportResult['imported'] = [];
  for (const [i, row] of rows.entries()) {
    const { shown } = row;
    const id = randomUUID();
    const referenceNumber = await generateBookingReference(manager);
    bookings.push({
      id,
      property_id: propertyId,
      room_id: row.roomId!,
      guest_id: guestIds[i],
      reference_number: referenceNumber,
      check_in: shown.checkIn!,
      check_out: shown.checkOut!,
      nights: shown.nights!,
      total_price: row.totalCents / 100,
      nightly_rate: Math.round(row.totalCents / shown.nights!) / 100,
      status: shown.status!,
      source: shown.source,
      source_ref: row.sourceRef!,
      guest_count: shown.guests,
      internal_notes: notesOf(row),
    });
    if (row.paidCents > 0) {
      payments.push({
        booking_id: id,
        property_id: propertyId,
        amount: row.paidCents / 100,
        payment_type:
          row.paidCents === row.totalCents
            ? PaymentType.FULL
            : PaymentType.DEPOSIT,
        status: PaymentStatus.COMPLETED,
        provider: PaymentProvider.EFT,
        paid_at: new Date(),
        notes: PAID_NOTE,
      });
    }
    imported.push({ line: shown.line, id, referenceNumber });
  }
  await manager.insert(Booking, bookings);
  if (payments.length) await manager.insert(Payment, payments);
  await manager.query(
    `UPDATE room_availability a SET status = 'booked', booking_id = s.id, updated_at = NOW()
       FROM unnest($1::uuid[], $2::date[], $3::date[], $4::uuid[]) AS s(room_id, check_in, check_out, id)
      WHERE a.room_id = s.room_id AND a.date >= s.check_in AND a.date < s.check_out`,
    [...stays, imported.map((b) => b.id)],
  );
  return imported;
}

function notesOf({ shown }: CheckedRow): string | undefined {
  const lines = [
    shown.notes,
    shown.warnings.some((w) => w.code === 'other_guest_name') &&
      `Name in the imported file: ${shown.guestName}`,
    shown.reference && referenceNote(shown.reference, shown.room),
  ];
  return lines.filter(Boolean).join('\n') || undefined;
}

/** A guest record found by email keeps its own name, which may surprise the person importing. */
export function warnAboutOtherNames(
  rows: CheckedRow[],
  guests: Map<string, KnownGuest>,
): void {
  const names = new Map(
    [...guests].map(([email, guest]) => [email, guest.name]),
  );
  for (const { shown } of rows) {
    if (!shown.email) continue;
    const email = shown.email.toLowerCase();
    const name = names.get(email);
    if (name === undefined) names.set(email, shown.guestName);
    else if (sameText(name) !== sameText(shown.guestName)) {
      shown.warnings.push({
        code: 'other_guest_name',
        message: `${shown.email} already belongs to ${name.trim()}, so the booking goes under that name.`,
      });
    }
  }
}
