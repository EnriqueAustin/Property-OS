import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Guest } from '../bookings/entities/guest.entity';
import { phoneCore, scrubGuestText, TextTable } from './popia-text-scrub';

type Tx = Pick<EntityManager, 'query'>;

/** Booking statuses that block erasure and retention anonymisation. */
export const ACTIVE_BOOKING_STATUSES = ['pending', 'confirmed', 'checked_in'];
export const ACTIVE_BOOKINGS_MESSAGE =
  'This guest still has a current or upcoming booking. Check them out or cancel it first.';

export const ERASED_EMAIL_SUFFIX = '@anonymised.local';
export const erasedEmailFor = (guestId: string) =>
  `erased-${guestId.slice(0, 8)}${ERASED_EMAIL_SUFFIX}`;

/** Who asked for an erasure, kept in the audit log. Never holds personal details. */
export interface ErasureRecord {
  userId?: string;
  reason: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * The guest's enquiries: by address, through an accepted quote, or, when the
 * enquiry has no address of its own, by phone number or an otherwise anonymous
 * identical name. Params: $1 guest, $2 property, $3 email, $4 phone, $5 name.
 */
export const GUEST_ENQUIRIES = `
  SELECT e.id FROM enquiries e
   WHERE e.property_id = $2
     AND (($3::text IS NOT NULL AND lower(e.email) = lower($3))
       OR (e.email IS NULL AND $4::text IS NOT NULL
           AND right(regexp_replace(e.phone, '[^0-9]', '', 'g'), length($4)) = $4)
       OR (e.email IS NULL AND e.phone IS NULL AND lower(e.guest_name) = lower($5::text))
       OR e.id IN (SELECT q.enquiry_id FROM enquiry_quotes q
                   JOIN bookings b ON b.id = q.booking_id WHERE b.guest_id = $1))`;

export const enquiryParams = (guest: Guest) => [
  guest.id,
  guest.property_id,
  guest.email || null,
  phoneCore(guest.phone),
  `${guest.first_name ?? ''} ${guest.last_name ?? ''}`.trim(),
];

const OF_BOOKING = 'booking_id = ANY($2::uuid[])';
const CHANNEL_ROWS =
  'channel_id IN (SELECT id FROM channels WHERE property_id = $1)';
const ACCOUNTING_ROWS =
  'connection_id IN (SELECT id FROM accounting_connections WHERE property_id = $1)';

/** Every table where staff, a guest or a provider can have written about a guest. */
const TEXT_TABLES: TextTable[] = [
  {
    table: 'bookings',
    text: [
      'special_requests',
      'internal_notes',
      'dietary_requirements',
      'cancellation_reason',
    ],
  },
  { table: 'guests', text: ['notes'] },
  { table: 'notifications', text: ['subject', 'body', 'error_message'] },
  {
    table: 'audit_log',
    json: ['old_values', 'new_values'],
    about: `entity_id = ANY($2::uuid[])
      OR old_values->>'booking_id' = ANY($2::text[])
      OR entity_id IN (SELECT id FROM folio_items WHERE ${OF_BOOKING}
                       UNION ALL SELECT id FROM payments WHERE ${OF_BOOKING}
                       UNION ALL SELECT id FROM refunds WHERE ${OF_BOOKING}
                       UNION ALL SELECT id FROM invoices WHERE ${OF_BOOKING})`,
  },
  {
    table: 'housekeeping_tasks',
    text: ['title', 'notes', 'resolution_notes'],
    about: OF_BOOKING,
  },
  {
    table: 'folio_items',
    text: ['description', 'notes', 'void_reason'],
    about: OF_BOOKING,
  },
  {
    table: 'payments',
    text: ['notes', 'eft_reference'],
    json: ['provider_data'],
    about: OF_BOOKING,
  },
  {
    table: 'refunds',
    text: ['reason_details', 'notes'],
    json: ['provider_data'],
    about: OF_BOOKING,
  },
  {
    table: 'invoices',
    text: ['notes'],
    json: ['line_items'],
    about: OF_BOOKING,
  },
  { table: 'enquiries', text: ['message', 'lost_reason'] },
  { table: 'enquiry_quotes', text: ['note', 'terms'], about: OF_BOOKING },
  { table: 'reviews', text: ['comment', 'owner_response'], about: OF_BOOKING },
  {
    table: 'smart_alerts',
    text: ['title', 'message', 'suggested_action'],
    json: ['metadata'],
  },
  {
    table: 'room_availability',
    text: ['blocked_reason'],
    scope: 'room_id IN (SELECT id FROM rooms WHERE property_id = $1)',
    about: OF_BOOKING,
  },
  { table: 'channels', text: ['last_sync_error'] },
  { table: 'channex_revisions', text: ['error_message'], about: OF_BOOKING },
  {
    table: 'sync_logs',
    text: ['error_message'],
    json: ['details'],
    scope: CHANNEL_ROWS,
  },
  { table: 'accounting_connections', text: ['last_error'] },
  {
    table: 'accounting_mappings',
    text: ['last_error'],
    scope: ACCOUNTING_ROWS,
  },
  {
    table: 'accounting_sync_logs',
    text: ['error_message'],
    scope: ACCOUNTING_ROWS,
  },
];

/**
 * Irreversibly anonymises a guest in every table that holds their data. Amounts,
 * dates, statuses and invoice numbers are kept for tax records.
 */
export async function eraseGuest(
  tx: Tx,
  guest: Guest,
  record?: ErasureRecord,
): Promise<void> {
  // Creating a booking needs this row too, so none can slip in before the commit.
  await tx.query(`SELECT id FROM guests WHERE id = $1 FOR UPDATE`, [guest.id]);
  const bookings: { id: string; status: string; reference_number: string }[] =
    await tx.query(
      `SELECT id, status, reference_number FROM bookings WHERE guest_id = $1`,
      [guest.id],
    );
  if (bookings.some((b) => ACTIVE_BOOKING_STATUSES.includes(b.status))) {
    throw new ConflictException(ACTIVE_BOOKINGS_MESSAGE);
  }

  await eraseBookingRecords(tx, guest);
  await eraseContactRecords(
    tx,
    guest,
    bookings.map((b) => b.reference_number),
  );
  await scrubGuestText(
    tx,
    TEXT_TABLES,
    guest,
    bookings.map((b) => b.id),
  );
  await tx.query(
    `UPDATE guests
        SET first_name = 'Anonymised', last_name = 'Guest', email = $2, phone = NULL,
            id_number = NULL, id_type = NULL, notes = NULL, country = NULL
      WHERE id = $1`,
    [guest.id, erasedEmailFor(guest.id)],
  );
  await tx.query(
    `UPDATE erasure_requests SET status = 'completed', completed_at = now()
      WHERE guest_id = $1 AND status IN ('pending', 'confirmed')`,
    [guest.id],
  );
  if (record) {
    await tx.query(
      `INSERT INTO audit_log
         (property_id, user_id, action, entity_type, entity_id, new_values, ip_address, user_agent)
       VALUES ($1, $2, 'guest.erased', 'guest', $3, jsonb_build_object('reason', $4::text), $5, $6)`,
      [
        guest.property_id,
        record.userId ?? null,
        guest.id,
        record.reason,
        record.ipAddress ?? null,
        record.userAgent ?? null,
      ],
    );
  }
}

async function eraseBookingRecords(tx: Tx, guest: Guest): Promise<void> {
  const ofGuest = 'booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)';

  await tx.query(
    `UPDATE bookings
        SET special_requests = NULL, internal_notes = NULL, dietary_requirements = NULL,
            vehicle_registration = NULL, expected_arrival_time = NULL, cancellation_reason = NULL
      WHERE guest_id = $1`,
    [guest.id],
  );
  await tx.query(`UPDATE payments SET notes = NULL WHERE ${ofGuest}`, [
    guest.id,
  ]);
  await tx.query(
    `UPDATE refunds SET notes = NULL, reason_details = NULL WHERE ${ofGuest}`,
    [guest.id],
  );
  await tx.query(`UPDATE folio_items SET notes = NULL WHERE ${ofGuest}`, [
    guest.id,
  ]);
  await tx.query(
    `UPDATE housekeeping_tasks SET notes = NULL, resolution_notes = NULL WHERE ${ofGuest}`,
    [guest.id],
  );
  await tx.query(
    `UPDATE invoices
        SET guest_details = jsonb_build_object('name', 'Anonymised Guest', 'email', $3::text)
      WHERE guest_details IS NOT NULL AND property_id = $2 AND ${ofGuest}`,
    [guest.id, guest.property_id, erasedEmailFor(guest.id)],
  );
  await tx.query(`UPDATE reviews SET comment = NULL WHERE guest_id = $1`, [
    guest.id,
  ]);
  // The consent trail stays as evidence, without network identifiers.
  await tx.query(
    `UPDATE guest_consents
        SET status = 'withdrawn', withdrawn_at = COALESCE(withdrawn_at, now()),
            ip_address = NULL, user_agent = NULL
      WHERE guest_id = $1`,
    [guest.id],
  );
}

async function eraseContactRecords(
  tx: Tx,
  guest: Guest,
  bookingReferences: string[],
): Promise<void> {
  const email = guest.email || null;
  await tx.query(
    `UPDATE notifications
        SET recipient_email = NULL, recipient_phone = NULL,
            subject = '[erased]', body = '[erased]', error_message = NULL
      WHERE booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)
         OR (property_id = $3
             AND (($2::text IS NOT NULL AND lower(recipient_email) = lower($2))
               OR ($4::text IS NOT NULL
                   AND right(regexp_replace(recipient_phone, '[^0-9]', '', 'g'), length($4)) = $4)))`,
    [guest.id, email, guest.property_id, phoneCore(guest.phone)],
  );
  await tx.query(
    `UPDATE abandoned_bookings
        SET email = $3, first_name = NULL, last_name = NULL
      WHERE property_id = $1
        AND (($2::text IS NOT NULL AND lower(email) = lower($2))
          OR recovered_booking_ref = ANY($4::text[]))`,
    [guest.property_id, email, erasedEmailFor(guest.id), bookingReferences],
  );
  await tx.query(
    `DELETE FROM guest_access_tokens
      WHERE booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)
         OR ($2::text IS NOT NULL AND property_id = $3 AND lower(email) = lower($2))`,
    [guest.id, email, guest.property_id],
  );
  await tx.query(
    `WITH mine AS (${GUEST_ENQUIRIES}
     ), quotes AS (
       UPDATE enquiry_quotes SET note = NULL, emailed_to = NULL
        WHERE enquiry_id IN (SELECT id FROM mine)
     ), owner_emails AS (
       UPDATE notifications n SET subject = '[erased]', body = '[erased]'
         FROM mine
        WHERE n.property_id = $2 AND n.body LIKE '%/dashboard/enquiries/' || mine.id::text || '%'
     )
     UPDATE enquiries
        SET guest_name = 'Anonymised Guest', email = NULL, phone = NULL,
            message = NULL, lost_reason = NULL
      WHERE id IN (SELECT id FROM mine)`,
    enquiryParams(guest),
  );
}
