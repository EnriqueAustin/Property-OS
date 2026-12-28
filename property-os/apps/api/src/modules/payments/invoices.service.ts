import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { BOOKING_EVENTS } from '../bookings/events/booking.events';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Invoice, InvoiceLineItem, InvoiceStatus, InvoiceType } from './entities/invoice.entity';
import { Payment } from './entities/payment.entity';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import {
  PAYMENT_EVENTS,
  InvoiceGeneratedEvent,
  InvoiceSendRequestedEvent,
  InvoiceFailedEvent,
} from './events/payment.events';
import { computeLedger } from './utils/ledger';
import { fromCents, toCents, vatFromGrossCents } from './utils/money';
import { todayInTz } from './utils/dates';

/**
 * Invoice numbering: INV-YYYY-NNNN / CN-YYYY-NNNN. One gap-free counter row per
 * (property, year, kind) in `invoice_sequences`. The counter is advanced with a single
 * INSERT ... ON CONFLICT DO UPDATE inside the invoice's own transaction, so the row lock
 * serialises concurrent issuers and a rolled-back invoice also rolls back its number.
 * Credit notes use kind CN and never consume INV numbers.
 *
 * Invoice amounts (see utils/ledger.ts for the ledger design): `total` is the gross
 * (VAT-inclusive) amount, `vat_amount` = total * rate/(100+rate), `subtotal` = total - vat
 * (ex VAT). Line item totals are gross.
 */
@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    @InjectRepository(Invoice)
    private invoicesRepo: Repository<Invoice>,
    @InjectRepository(Payment)
    private paymentsRepo: Repository<Payment>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    private dataSource: DataSource,
    private eventEmitter: EventEmitter2,
  ) {}

  async generateInvoice(
    propertyId: string,
    bookingId: string,
    options?: { type?: InvoiceType; includeVat?: boolean; vatRate?: number },
  ) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest', 'room'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.status === BookingStatus.CANCELLED) {
      throw new BadRequestException('Cannot issue an invoice for a cancelled booking');
    }

    const property = await this.propertiesRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    const invoiceType = options?.type ?? InvoiceType.TAX_INVOICE;
    const vatRate = options?.vatRate ?? 15;
    // Only a VAT-registered business may charge VAT.
    const includeVat = !!property.vat_number && options?.includeVat !== false;

    // A booking has at most one active invoice.
    const findActive = async (repo: Repository<Invoice>) => {
      if (invoiceType !== InvoiceType.TAX_INVOICE) return null;
      const latest = await repo.findOne({
        where: { booking_id: bookingId, property_id: propertyId, invoice_type: InvoiceType.TAX_INVOICE },
        order: { created_at: 'DESC' },
      });
      return latest && latest.status !== InvoiceStatus.CANCELLED ? latest : null;
    };
    const existing = await findActive(this.invoicesRepo);
    if (existing) return existing;

    const { saved, isNew } = await this.dataSource.transaction(async (manager) => {
      // Simultaneous requests queue here, so the second one finds the first one's invoice.
      await manager.query(`SELECT 1 FROM bookings WHERE id = $1 FOR UPDATE`, [bookingId]);
      const issued = await findActive(manager.getRepository(Invoice));
      if (issued) return { saved: issued, isNew: false };

      const ledger = await computeLedger(manager, propertyId, booking);
      if (ledger.totalCents <= 0) {
        throw new BadRequestException('Booking has no charges to invoice');
      }

      const lineItems = await this.buildLineItems(manager, booking, propertyId);
      const totalCents = ledger.totalCents;
      const vatCents = includeVat ? vatFromGrossCents(totalCents, vatRate) : 0;
      const paidCents = ledger.paidCents;

      let status = InvoiceStatus.ISSUED;
      if (paidCents >= totalCents) status = InvoiceStatus.PAID;
      else if (paidCents > 0) status = InvoiceStatus.PARTIALLY_PAID;

      const issueDate = todayInTz(property.timezone);
      const invoiceNumber = await this.nextNumber(manager, propertyId, 'INV', issueDate);

      const invoice = manager.create(Invoice, {
        invoice_number: invoiceNumber,
        booking_id: bookingId,
        property_id: propertyId,
        invoice_type: invoiceType,
        status,
        issue_date: issueDate,
        due_date: booking.balance_due_date || booking.check_in,
        subtotal: fromCents(totalCents - vatCents),
        vat_rate: includeVat ? vatRate : 0,
        vat_amount: fromCents(vatCents),
        total: fromCents(totalCents),
        currency: booking.currency,
        amount_paid: fromCents(paidCents),
        line_items: lineItems,
        guest_details: {
          name: booking.guest
            ? `${booking.guest.first_name} ${booking.guest.last_name}`
            : 'Guest',
          email: booking.guest?.email || '',
          phone: booking.guest?.phone || '',
        },
        property_details: {
          name: property.name,
          address: [property.address_line1, property.city, property.province, property.postal_code]
            .filter(Boolean)
            .join(', '),
          email: property.email || '',
          phone: property.phone || '',
          vat_number: includeVat ? property.vat_number! : undefined,
        },
      });
      return { saved: await manager.save(Invoice, invoice), isNew: true };
    });
    if (!isNew) return saved;

    this.eventEmitter.emit(
      PAYMENT_EVENTS.INVOICE_GENERATED,
      new InvoiceGeneratedEvent(bookingId, saved.id, saved.invoice_number),
    );

    this.logger.log(`Invoice ${saved.invoice_number} generated for booking ${booking.reference_number}`);
    return saved;
  }

  private async buildLineItems(
    manager: EntityManager,
    booking: Booking,
    propertyId: string,
  ): Promise<InvoiceLineItem[]> {
    const lines: InvoiceLineItem[] = [
      {
        description: `Accommodation: ${booking.nights} night(s) @ ${booking.currency} ${Number(booking.nightly_rate).toFixed(2)}`,
        quantity: booking.nights,
        unit_price: Number(booking.nightly_rate),
        total: Number(booking.total_price),
      },
    ];
    const folio: any[] =
      (await manager.query(
        `SELECT category, description, amount, quantity, total, is_credit
           FROM folio_items
          WHERE booking_id = $1 AND property_id = $2 AND voided_at IS NULL
            AND category NOT IN ('room_charge', 'payment', 'deposit', 'refund')
          ORDER BY created_at ASC`,
        [booking.id, propertyId],
      )) ?? [];
    for (const f of folio) {
      const sign = f.is_credit ? -1 : 1;
      lines.push({
        description: f.is_credit ? `Discount: ${f.description}` : f.description,
        quantity: Number(f.quantity) || 1,
        unit_price: sign * Number(f.amount),
        total: sign * fromCents(toCents(f.total)),
      });
    }
    return lines;
  }

  /** Atomically allocate the next gap-free number; must run inside the invoice transaction. */
  async nextNumber(
    manager: EntityManager,
    propertyId: string,
    kind: 'INV' | 'CN',
    issueDate: string,
  ): Promise<string> {
    const year = Number(issueDate.slice(0, 4));
    // The candidate value is never below the highest number already issued
    // for this property/year/kind. That keeps the counter correct when
    // invoices were written without it (seed data, imports, rows created
    // before the migration), which would otherwise restart at 0001 and
    // collide. The counter row lock still serialises concurrent allocations.
    const rows = await manager.query(
      `INSERT INTO invoice_sequences (property_id, year, kind, last_value)
       VALUES ($1, $2::int, $3::varchar, 1 + COALESCE((
         SELECT MAX(substring(invoice_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::int)
         FROM invoices
         WHERE property_id = $1 AND invoice_number LIKE $3::varchar || '-' || $2::int::text || '-%'
       ), 0))
       ON CONFLICT (property_id, year, kind)
       DO UPDATE SET last_value = GREATEST(invoice_sequences.last_value + 1, EXCLUDED.last_value)
       RETURNING last_value`,
      [propertyId, year, kind],
    );
    const seq = Number(rows[0].last_value);
    return `${kind}-${year}-${String(seq).padStart(4, '0')}`;
  }

  async listInvoices(propertyId: string, query: { status?: string; page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.invoicesRepo
      .createQueryBuilder('i')
      .leftJoinAndSelect('i.booking', 'b')
      .where('i.property_id = :propertyId', { propertyId });

    if (query.status) {
      qb.andWhere('i.status = :status', { status: query.status });
    }

    qb.orderBy('i.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getInvoice(invoiceId: string, propertyId: string) {
    const invoice = await this.invoicesRepo.findOne({
      where: { id: invoiceId, property_id: propertyId },
      relations: ['booking'],
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  /** Staff lookup by invoice number (numbers are unique per property). */
  async getInvoiceByNumberForProperty(invoiceNumber: string, propertyId: string) {
    const invoice = await this.invoicesRepo.findOne({
      where: { invoice_number: invoiceNumber, property_id: propertyId },
      relations: ['booking'],
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  /** Latest tax invoice for the booking (a credit note is only returned if nothing else exists). */
  async getInvoiceForBooking(bookingId: string, propertyId: string) {
    const invoices = await this.invoicesRepo.find({
      where: { booking_id: bookingId, property_id: propertyId },
      relations: ['booking'],
      order: { created_at: 'DESC' },
    });
    const invoice =
      invoices.find(
        (i) => i.invoice_type !== InvoiceType.CREDIT_NOTE && i.status !== InvoiceStatus.CANCELLED,
      ) ??
      invoices.find((i) => i.invoice_type !== InvoiceType.CREDIT_NOTE) ??
      invoices[0];
    if (!invoice) throw new NotFoundException('No invoice found for this booking');
    return invoice;
  }

  /**
   * Public guest lookup (B2). Scoped to one property (by slug), the email must match the
   * booking's guest, and only a guest-safe view is returned: no booking/guest relations,
   * ids, id_number or internal notes. Every miss is the same 404 (no enumeration signal).
   */
  async getInvoiceByNumber(invoiceNumber: string, email: string, propertySlug: string) {
    if (!invoiceNumber || !email || !propertySlug) {
      throw new NotFoundException('Invoice not found');
    }
    const property = await this.propertiesRepo.findOne({
      where: { slug: propertySlug },
      select: ['id', 'slug'],
    });
    if (!property) throw new NotFoundException('Invoice not found');

    const invoice = await this.invoicesRepo.findOne({
      where: { invoice_number: invoiceNumber, property_id: property.id },
      relations: ['booking', 'booking.guest'],
    });
    const guestEmail = invoice?.booking?.guest?.email?.trim().toLowerCase();
    if (!invoice || !guestEmail || guestEmail !== email.trim().toLowerCase()) {
      throw new NotFoundException('Invoice not found');
    }
    return toPublicInvoice(invoice);
  }

  async cancelInvoice(invoiceId: string, propertyId: string) {
    const invoice = await this.getInvoice(invoiceId, propertyId);
    if (invoice.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException('Invoice is already cancelled');
    }
    invoice.status = InvoiceStatus.CANCELLED;
    return this.invoicesRepo.save(invoice);
  }

  async generateCreditNote(
    propertyId: string,
    bookingId: string,
    refundAmount: number,
    originalInvoiceId?: string,
  ) {
    const amountCents = toCents(refundAmount);
    if (!Number.isFinite(Number(refundAmount)) || amountCents <= 0) {
      throw new BadRequestException('Credit note amount must be greater than 0');
    }

    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest'],
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const property = await this.propertiesRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    return this.dataSource.transaction(async (manager) => {
      // Lock the invoices being credited so concurrent credit notes cannot over-credit.
      const originals: Invoice[] = await manager
        .getRepository(Invoice)
        .createQueryBuilder('i')
        .setLock('pessimistic_write')
        .where('i.booking_id = :bookingId AND i.property_id = :propertyId', { bookingId, propertyId })
        .andWhere('i.invoice_type != :cn AND i.status != :cancelled', {
          cn: InvoiceType.CREDIT_NOTE,
          cancelled: InvoiceStatus.CANCELLED,
        })
        .orderBy('i.created_at', 'DESC')
        .getMany();
      const original = originalInvoiceId
        ? originals.find((i) => i.id === originalInvoiceId)
        : originals[0];
      if (!original) {
        throw new BadRequestException('No active invoice exists to credit for this booking');
      }

      const prior = await manager.getRepository(Invoice).find({
        where: { booking_id: bookingId, property_id: propertyId, invoice_type: InvoiceType.CREDIT_NOTE },
      });
      const priorCents = prior
        .filter((c) => c.status !== InvoiceStatus.CANCELLED)
        .reduce((s, c) => s + toCents(c.total), 0);
      const remainingCents = toCents(original.total) - priorCents;
      if (amountCents > remainingCents) {
        throw new BadRequestException(
          `Credit note exceeds the creditable amount (${fromCents(Math.max(remainingCents, 0)).toFixed(2)} remaining on ${original.invoice_number})`,
        );
      }

      const issueDate = todayInTz(property.timezone);
      const invoiceNumber = await this.nextNumber(manager, propertyId, 'CN', issueDate);
      const vatRate = Number(original.vat_rate);
      const vatCents = vatRate > 0 ? vatFromGrossCents(amountCents, vatRate) : 0;

      const invoice = manager.create(Invoice, {
        invoice_number: invoiceNumber,
        booking_id: bookingId,
        property_id: propertyId,
        invoice_type: InvoiceType.CREDIT_NOTE,
        status: InvoiceStatus.ISSUED,
        issue_date: issueDate,
        due_date: issueDate,
        subtotal: fromCents(amountCents - vatCents),
        vat_rate: vatRate,
        vat_amount: fromCents(vatCents),
        total: fromCents(amountCents),
        currency: booking.currency,
        amount_paid: 0,
        notes: `Credit against ${original.invoice_number}`,
        line_items: [
          {
            description: `Refund for booking ${booking.reference_number} (against ${original.invoice_number})`,
            quantity: 1,
            unit_price: fromCents(amountCents),
            total: fromCents(amountCents),
          },
        ],
        guest_details: {
          name: booking.guest
            ? `${booking.guest.first_name} ${booking.guest.last_name}`
            : 'Guest',
          email: booking.guest?.email || '',
        },
        property_details: {
          name: property.name,
          address: [property.address_line1, property.city, property.province, property.postal_code]
            .filter(Boolean)
            .join(', '),
          vat_number: original.property_details?.vat_number,
        },
      });
      return manager.save(Invoice, invoice);
    });
  }

  /**
   * Queues the invoice email. Delivery is owned by the notifications module, which listens for
   * PAYMENT_EVENTS.INVOICE_SEND_REQUESTED (`invoice.send_requested`).
   */
  async sendInvoiceEmail(propertyId: string, bookingId: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest'],
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const guestEmail = booking.guest?.email;
    if (!guestEmail) throw new BadRequestException('Guest has no email address on file');

    const invoice = await this.getInvoiceForBooking(bookingId, propertyId);
    const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });

    this.eventEmitter.emit(
      PAYMENT_EVENTS.INVOICE_SEND_REQUESTED,
      new InvoiceSendRequestedEvent(
        propertyId,
        bookingId,
        invoice.id,
        invoice.invoice_number,
        guestEmail,
        invoice.guest_details?.name || 'Guest',
        Number(invoice.total),
        invoice.currency,
        invoice.due_date,
        property?.name ?? invoice.property_details?.name ?? '',
      ),
    );
    this.logger.log(`Invoice ${invoice.invoice_number} email requested for booking ${booking.reference_number}`);
    return {
      success: true,
      message: `Invoice ${invoice.invoice_number} email queued for ${guestEmail}`,
      invoiceNumber: invoice.invoice_number,
    };
  }

  @OnEvent(BOOKING_EVENTS.CHECKED_OUT)
  async handleBookingCheckedOut(payload: { bookingId: string; propertyId: string }) {
    try {
      this.logger.log(`Auto-generating invoice for booking ${payload.bookingId} on checkout`);
      await this.generateInvoice(payload.propertyId, payload.bookingId);
    } catch (error: any) {
      // Never swallow silently: log at error level and emit an event so alerts can raise it.
      this.logger.error(
        `Failed to auto-generate invoice on checkout for booking ${payload.bookingId}: ${error.message}`,
        error.stack,
      );
      this.eventEmitter.emit(
        PAYMENT_EVENTS.INVOICE_FAILED,
        new InvoiceFailedEvent(payload.propertyId, payload.bookingId, error.message),
      );
    }
  }
}

/** Guest-safe invoice view for the public lookup (B2): no ids, relations or internal notes. */
export function toPublicInvoice(invoice: Invoice) {
  return {
    invoiceNumber: invoice.invoice_number,
    invoiceType: invoice.invoice_type,
    status: invoice.status,
    issueDate: invoice.issue_date,
    dueDate: invoice.due_date,
    currency: invoice.currency,
    subtotal: Number(invoice.subtotal),
    vatRate: Number(invoice.vat_rate),
    vatAmount: Number(invoice.vat_amount),
    total: Number(invoice.total),
    amountPaid: Number(invoice.amount_paid),
    lineItems: (invoice.line_items || []).map((li) => ({
      description: li.description,
      quantity: Number(li.quantity),
      unitPrice: Number(li.unit_price),
      total: Number(li.total),
    })),
    guest: invoice.guest_details
      ? { name: invoice.guest_details.name, email: invoice.guest_details.email }
      : null,
    property: invoice.property_details ?? null,
    bookingReference: invoice.booking?.reference_number ?? null,
  };
}
