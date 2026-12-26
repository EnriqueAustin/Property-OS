import { toCents, fromCents } from './money';

/**
 * BOOKING LEDGER - single source of truth for what a guest owes (W-E / UAT H4).
 *
 *   charges   = booking.total_price (room, ex any folio room_charge mirror line)
 *             + folio lines that are not credits and not category room_charge
 *   discounts = folio credit lines with category `discount`
 *   total     = charges - discounts                        (the invoice total, VAT inclusive)
 *   paid      = completed `payments` rows (non refund) ; refunded = completed refund rows
 *   balance   = total - paid + refunded                    (front desk balance == invoice due)
 *
 * The `payments` table is the only cash ledger. Folio payment / deposit / refund lines are
 * display mirrors: posting one creates a `payments` row (folio_items.payment_id links them) and
 * they are NEVER summed into the balance. Voided folio lines (voided_at set) are ignored.
 */
export interface BookingLedger {
  bookingId: string;
  roomCents: number;
  extraChargeCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  balanceCents: number;
}

export interface LedgerRunner {
  query(sql: string, params?: any[]): Promise<any[]>;
}

const MIRROR_CATEGORIES = ['payment', 'deposit', 'refund'];

export async function computeLedgers(
  runner: LedgerRunner,
  propertyId: string,
  bookings: Array<{ id: string; total_price: number | string }>,
): Promise<Record<string, BookingLedger>> {
  const out: Record<string, BookingLedger> = {};
  if (bookings.length === 0) return out;
  const ids = bookings.map((b) => b.id);

  const folio = await runner.query(
    `SELECT booking_id, category, is_credit, total
       FROM folio_items
      WHERE booking_id = ANY($1) AND property_id = $2 AND voided_at IS NULL`,
    [ids, propertyId],
  );
  const pays = await runner.query(
    `SELECT booking_id, payment_type, status, amount
       FROM payments
      WHERE booking_id = ANY($1) AND property_id = $2`,
    [ids, propertyId],
  );

  for (const b of bookings) {
    let extra = 0;
    let discount = 0;
    for (const f of folio) {
      if (f.booking_id !== b.id) continue;
      if (MIRROR_CATEGORIES.includes(f.category) || f.category === 'room_charge') continue;
      if (f.is_credit) discount += toCents(f.total);
      else extra += toCents(f.total);
    }
    let paid = 0;
    let refunded = 0;
    for (const p of pays) {
      if (p.booking_id !== b.id || p.status !== 'completed') continue;
      if (p.payment_type === 'refund') refunded += toCents(p.amount);
      else paid += toCents(p.amount);
    }
    const room = toCents(b.total_price);
    const total = room + extra - discount;
    out[b.id] = {
      bookingId: b.id,
      roomCents: room,
      extraChargeCents: extra,
      discountCents: discount,
      totalCents: total,
      paidCents: paid,
      refundedCents: refunded,
      balanceCents: total - paid + refunded,
    };
  }
  return out;
}

export async function computeLedger(
  runner: LedgerRunner,
  propertyId: string,
  booking: { id: string; total_price: number | string },
): Promise<BookingLedger> {
  return (await computeLedgers(runner, propertyId, [booking]))[booking.id];
}

export const ledgerToMoney = (l: BookingLedger) => ({
  totalOwed: fromCents(l.totalCents),
  totalPaid: fromCents(l.paidCents),
  totalRefunded: fromCents(l.refundedCents),
  balance: fromCents(l.balanceCents),
});
