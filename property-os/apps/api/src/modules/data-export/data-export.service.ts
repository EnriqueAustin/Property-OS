import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Enquiry } from '../enquiries/entities/enquiry.entity';
import { EnquiryQuote } from '../enquiries/entities/enquiry-quote.entity';
import { Repository, ObjectLiteral } from 'typeorm';
import { Booking } from '../bookings/entities/booking.entity';
import { Guest } from '../bookings/entities/guest.entity';
import { Invoice } from '../payments/entities/invoice.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Room } from '../inventory/entities/room.entity';
import { AuditService } from '../audit/audit.service';
import { csvRow } from './csv.util';

type WriteFn = (chunk: string) => void;

const BATCH_SIZE = 500;

export type ExportTable =
  | 'bookings'
  | 'guests'
  | 'invoices'
  | 'payments'
  | 'rooms';

/**
 * Tenant data export / offboarding (audit "Data export / offboarding"). Streams
 * the property's records as CSV (or a combined JSON document) in batches so a
 * large property doesn't load every row into memory at once. Every export is
 * written to the audit log.
 */
@Injectable()
export class DataExportService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingsRepo: Repository<Booking>,
    @InjectRepository(Guest)
    private readonly guestsRepo: Repository<Guest>,
    @InjectRepository(Invoice)
    private readonly invoicesRepo: Repository<Invoice>,
    @InjectRepository(Payment)
    private readonly paymentsRepo: Repository<Payment>,
    @InjectRepository(Enquiry)
    private readonly enquiriesRepo: Repository<Enquiry>,
    @InjectRepository(EnquiryQuote)
    private readonly quotesRepo: Repository<EnquiryQuote>,
    @InjectRepository(Room)
    private readonly roomsRepo: Repository<Room>,
    private readonly audit: AuditService,
  ) {}

  async logExport(
    propertyId: string,
    userId: string | undefined,
    table: string,
    req?: { ip?: string; userAgent?: string },
  ) {
    await this.audit.log({
      propertyId,
      userId,
      action: 'data_export',
      entityType: 'property',
      entityId: propertyId,
      newValues: { table },
      ipAddress: req?.ip,
      userAgent: req?.userAgent,
    });
  }

  /** Iterate a property-scoped table in batches, newest-safe by created_at. */
  private async eachBatch<T extends ObjectLiteral>(
    repo: Repository<T>,
    propertyColumn: string,
    propertyId: string,
    handle: (rows: T[]) => void,
  ) {
    let skip = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const rows = await repo.find({
        where: { [propertyColumn]: propertyId } as any,
        order: { created_at: 'ASC' } as any,
        skip,
        take: BATCH_SIZE,
      });
      if (rows.length === 0) break;
      handle(rows);
      if (rows.length < BATCH_SIZE) break;
      skip += BATCH_SIZE;
    }
  }

  async streamBookingsCsv(propertyId: string, write: WriteFn) {
    write(
      csvRow([
        'id',
        'reference_number',
        'status',
        'check_in',
        'check_out',
        'nights',
        'guest_count',
        'total_price',
        'currency',
        'nightly_rate',
        'deposit_amount',
        'discount_amount',
        'source',
        'room_id',
        'guest_id',
        'group_id',
        'special_requests',
        'cancelled_at',
        'created_at',
      ]),
    );
    await this.eachBatch<Booking>(
      this.bookingsRepo,
      'property_id',
      propertyId,
      (rows) => {
        for (const b of rows) {
          write(
            csvRow([
              b.id,
              b.reference_number,
              b.status,
              b.check_in,
              b.check_out,
              b.nights,
              b.guest_count,
              b.total_price,
              b.currency,
              b.nightly_rate,
              b.deposit_amount,
              b.discount_amount,
              b.source,
              b.room_id,
              b.guest_id,
              b.group_id,
              b.special_requests,
              b.cancelled_at,
              b.created_at,
            ]),
          );
        }
      },
    );
  }

  async streamGuestsCsv(propertyId: string, write: WriteFn) {
    write(
      csvRow([
        'id',
        'first_name',
        'last_name',
        'email',
        'phone',
        'country',
        'id_number',
        'total_stays',
        'total_revenue',
        'last_stay_date',
        'created_at',
      ]),
    );
    await this.eachBatch<Guest>(
      this.guestsRepo,
      'property_id',
      propertyId,
      (rows) => {
        for (const g of rows) {
          write(
            csvRow([
              g.id,
              g.first_name,
              g.last_name,
              g.email,
              g.phone,
              g.country,
              g.id_number,
              g.total_stays,
              g.total_revenue,
              g.last_stay_date,
              g.created_at,
            ]),
          );
        }
      },
    );
  }

  async streamInvoicesCsv(propertyId: string, write: WriteFn) {
    write(
      csvRow([
        'id',
        'invoice_number',
        'booking_id',
        'invoice_type',
        'status',
        'issue_date',
        'due_date',
        'subtotal',
        'vat_rate',
        'vat_amount',
        'total',
        'currency',
        'amount_paid',
        'created_at',
      ]),
    );
    await this.eachBatch<Invoice>(
      this.invoicesRepo,
      'property_id',
      propertyId,
      (rows) => {
        for (const i of rows) {
          write(
            csvRow([
              i.id,
              i.invoice_number,
              i.booking_id,
              i.invoice_type,
              i.status,
              i.issue_date,
              i.due_date,
              i.subtotal,
              i.vat_rate,
              i.vat_amount,
              i.total,
              i.currency,
              i.amount_paid,
              i.created_at,
            ]),
          );
        }
      },
    );
  }

  async streamPaymentsCsv(propertyId: string, write: WriteFn) {
    write(
      csvRow([
        'id',
        'booking_id',
        'amount',
        'currency',
        'payment_type',
        'status',
        'provider',
        'provider_ref',
        'eft_reference',
        'paid_at',
        'failed_at',
        'refunded_at',
        'created_at',
      ]),
    );
    await this.eachBatch<Payment>(
      this.paymentsRepo,
      'property_id',
      propertyId,
      (rows) => {
        for (const p of rows) {
          write(
            csvRow([
              p.id,
              p.booking_id,
              p.amount,
              p.currency,
              p.payment_type,
              p.status,
              p.provider,
              p.provider_ref,
              p.eft_reference,
              p.paid_at,
              p.failed_at,
              p.refunded_at,
              p.created_at,
            ]),
          );
        }
      },
    );
  }

  async streamRoomsCsv(propertyId: string, write: WriteFn) {
    write(
      csvRow([
        'id',
        'room_type_id',
        'name',
        'floor',
        'is_active',
        'sort_order',
        'notes',
        'created_at',
      ]),
    );
    await this.eachBatch<Room>(
      this.roomsRepo,
      'property_id',
      propertyId,
      (rows) => {
        for (const r of rows) {
          write(
            csvRow([
              r.id,
              r.room_type_id,
              r.name,
              r.floor,
              r.is_active,
              r.sort_order,
              r.notes,
              r.created_at,
            ]),
          );
        }
      },
    );
  }

  streamCsv(table: ExportTable, propertyId: string, write: WriteFn) {
    switch (table) {
      case 'bookings':
        return this.streamBookingsCsv(propertyId, write);
      case 'guests':
        return this.streamGuestsCsv(propertyId, write);
      case 'invoices':
        return this.streamInvoicesCsv(propertyId, write);
      case 'payments':
        return this.streamPaymentsCsv(propertyId, write);
      case 'rooms':
        return this.streamRoomsCsv(propertyId, write);
    }
  }

  /**
   * Streams a combined JSON document section by section so the whole dataset is
   * never held in memory at once.
   */
  async streamAllJson(propertyId: string, write: WriteFn) {
    write(
      `{"propertyId":${JSON.stringify(propertyId)},"exportedAt":${JSON.stringify(
        new Date().toISOString(),
      )},`,
    );

    const sections: Array<[string, () => Promise<void>]> = [
      ['bookings', () => this.jsonSection(this.bookingsRepo, propertyId, write)],
      ['guests', () => this.jsonSection(this.guestsRepo, propertyId, write)],
      ['invoices', () => this.jsonSection(this.invoicesRepo, propertyId, write)],
      ['payments', () => this.jsonSection(this.paymentsRepo, propertyId, write)],
      ['rooms', () => this.jsonSection(this.roomsRepo, propertyId, write)],
      ['enquiries', () => this.jsonSection(this.enquiriesRepo, propertyId, write)],
      ['quotes', () => this.jsonSection(this.quotesRepo, propertyId, write)],
    ];

    for (let s = 0; s < sections.length; s++) {
      const [name, run] = sections[s]!;
      write(`${JSON.stringify(name)}:[`);
      await run();
      write(s < sections.length - 1 ? '],' : ']');
    }

    write('}');
  }

  private async jsonSection<T extends ObjectLiteral>(
    repo: Repository<T>,
    propertyId: string,
    write: WriteFn,
  ) {
    let first = true;
    await this.eachBatch<T>(repo, 'property_id', propertyId, (rows) => {
      for (const row of rows) {
        write((first ? '' : ',') + JSON.stringify(row));
        first = false;
      }
    });
  }
}
