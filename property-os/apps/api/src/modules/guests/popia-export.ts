import type { EntityManager } from 'typeorm';
import { Booking } from '../bookings/entities/booking.entity';
import type { Guest } from '../bookings/entities/guest.entity';
import { GuestConsent } from './entities/guest-consent.entity';
import { maskIdNumber } from './pii-mask.util';
import { enquiryParams, GUEST_ENQUIRIES } from './popia-erasure';
import { phoneCore } from './popia-text-scrub';

const STAFF_NOTES_WITHHELD =
  'Notes that staff wrote on your bookings are not in this file, because they can mention other people. Ask the property for them.';

/**
 * Everything held about one guest (POPIA s23). Any failed query fails the whole
 * export: a document that is silently incomplete is worse than an error.
 */
export async function buildGuestExport(
  manager: EntityManager,
  guest: Guest,
  { withStaffNotes }: { withStaffNotes: boolean },
) {
  const bookings = await manager.find(Booking, {
    where: { guest_id: guest.id },
    order: { check_in: 'ASC' },
  });
  const ids = bookings.map((b) => b.id);
  const ofBookings = (sql: string): Promise<Record<string, unknown>[]> =>
    ids.length
      ? manager.query(`${sql} WHERE booking_id = ANY($1::uuid[])`, [ids])
      : Promise.resolve([]);

  const payments = await ofBookings(
    `SELECT booking_id, amount, currency, payment_type, status, provider, eft_reference,
            NULLIF(concat_ws(' ', provider_data->'itn'->>'name_first', provider_data->'itn'->>'name_last'), '') AS paid_by_name,
            provider_data->'itn'->>'email_address' AS paid_by_email,
            paid_at, created_at
       FROM payments`,
  );
  const refunds = await ofBookings(
    `SELECT booking_id, amount, currency, reason, status, created_at FROM refunds`,
  );
  const extras = await ofBookings(
    `SELECT booking_id, category, description, quantity, amount, total, created_at FROM folio_items`,
  );
  const invoices = await ofBookings(
    `SELECT booking_id, invoice_number, invoice_type, status, issue_date, due_date, subtotal,
            vat_amount, total, currency, amount_paid, guest_details AS made_out_to
       FROM invoices`,
  );
  const notifications = await manager.query(
    `SELECT booking_id, channel, template, subject, status, sent_at,
            CASE WHEN recipient_type = 'guest' THEN recipient_email END AS sent_to_email,
            CASE WHEN recipient_type = 'guest' THEN recipient_phone END AS sent_to_phone
       FROM notifications
      WHERE booking_id = ANY($1::uuid[])
         OR (property_id = $2
             AND (lower(recipient_email) = lower($3::text)
               OR right(regexp_replace(recipient_phone, '[^0-9]', '', 'g'), length($4::text)) = $4::text))`,
    [ids, guest.property_id, guest.email || null, phoneCore(guest.phone)],
  );
  const reviews = await manager.query(
    `SELECT booking_id, overall_rating, comment, owner_response, status, created_at
       FROM reviews WHERE guest_id = $1`,
    [guest.id],
  );
  const enquiries = await manager.query(
    `SELECT e.id, e.guest_name, e.email, e.phone, e.channel, e.message, e.check_in, e.check_out,
            e.guest_count, e.status, e.created_at
       FROM enquiries e WHERE e.id IN (${GUEST_ENQUIRIES})`,
    enquiryParams(guest),
  );
  const quotes = await manager.query(
    `SELECT enquiry_id, check_in, check_out, guest_count, total, currency, note, emailed_to, status, created_at
       FROM enquiry_quotes WHERE enquiry_id IN (${GUEST_ENQUIRIES})`,
    enquiryParams(guest),
  );
  const unfinishedBookings = await manager.query(
    `SELECT email, first_name, last_name, check_in, check_out, created_at
       FROM abandoned_bookings
      WHERE property_id = $1
        AND (lower(email) = lower($2::text) OR recovered_booking_ref = ANY($3::text[]))`,
    [
      guest.property_id,
      guest.email || null,
      bookings.map((b) => b.reference_number),
    ],
  );
  const consents = await manager.find(GuestConsent, {
    where: { guest_id: guest.id },
  });

  return {
    personalData: {
      firstName: guest.first_name,
      lastName: guest.last_name,
      email: guest.email,
      phone: guest.phone,
      country: guest.country,
      idType: guest.id_type ?? null,
      idNumber: maskIdNumber(guest.id_number),
      notes: guest.notes ?? null,
      createdAt: guest.created_at,
    },
    bookings: bookings.map((b) => ({
      reference: b.reference_number,
      checkIn: b.check_in,
      checkOut: b.check_out,
      nights: b.nights,
      guests: b.guest_count,
      status: b.status,
      source: b.source,
      total: Number(b.total_price),
      currency: b.currency,
      specialRequests: b.special_requests ?? null,
      dietaryRequirements: b.dietary_requirements ?? null,
      vehicleRegistration: b.vehicle_registration ?? null,
      expectedArrivalTime: b.expected_arrival_time ?? null,
      cancellationReason: b.cancellation_reason ?? null,
      onlineCheckInCompleted: b.online_check_in_completed ?? false,
      onlineCheckInAt: b.online_check_in_at ?? null,
      createdAt: b.created_at,
    })),
    payments,
    refunds,
    extras,
    invoices,
    notifications,
    reviews,
    enquiries,
    quotes,
    unfinishedBookings,
    consents: consents.map((c) => ({
      type: c.consent_type,
      status: c.status,
      grantedAt: c.granted_at,
      withdrawnAt: c.withdrawn_at,
      ipAddress: c.ip_address ?? null,
      userAgent: c.user_agent ?? null,
    })),
    staffNotes: withStaffNotes
      ? {
          bookings: bookings
            .filter((b) => b.internal_notes)
            .map((b) => ({
              reference: b.reference_number,
              note: b.internal_notes,
            })),
          payments: await ofBookings(`SELECT booking_id, notes FROM payments`),
          refunds: await ofBookings(
            `SELECT booking_id, reason_details, notes FROM refunds`,
          ),
          extras: await ofBookings(
            `SELECT booking_id, notes, void_reason FROM folio_items`,
          ),
          housekeeping: await ofBookings(
            `SELECT booking_id, title, notes, resolution_notes, due_date FROM housekeeping_tasks`,
          ),
        }
      : STAFF_NOTES_WITHHELD,
    exportedAt: new Date().toISOString(),
  };
}
