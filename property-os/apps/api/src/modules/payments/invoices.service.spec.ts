import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InvoicesService } from './invoices.service';
import { Invoice, InvoiceStatus, InvoiceType } from './entities/invoice.entity';
import { Payment } from './entities/payment.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import { PAYMENT_EVENTS } from './events/payment.events';

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => data),
  save: jest.fn((data) => ({ id: 'inv-1', ...data })),
  count: jest.fn().mockResolvedValue(0),
  createQueryBuilder: jest.fn(() => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  })),
});

const mockEventEmitter = { emit: jest.fn() };

/**
 * Fake DB for the invoice transaction: serves ledger inputs (folio rows, payments rows) and the
 * invoice_sequences upsert (one counter per property/year/kind, like the real ON CONFLICT row).
 */
let folioRows: any[] = [];
let paymentRows: any[] = [];
let sequences: Record<string, number> = {};
const fakeManager: any = {
  query: jest.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('invoice_sequences')) {
      const key = params.join('|');
      sequences[key] = (sequences[key] ?? 0) + 1;
      return [{ last_value: sequences[key] }];
    }
    if (sql.includes('FROM folio_items')) return folioRows;
    if (sql.includes('FROM payments')) return paymentRows;
    return [];
  }),
  create: jest.fn((_e: any, data: any) => data),
  save: jest.fn(async (_e: any, data: any) => ({ id: 'inv-' + data.invoice_number, ...data })),
  getRepository: jest.fn(),
};
const mockDataSource = {
  transaction: jest.fn(async (cb: any) => cb(fakeManager)),
};

const mockBooking = {
  id: 'booking-1',
  property_id: 'prop-1',
  reference_number: 'POS-2026-0001',
  nights: 3,
  nightly_rate: 1000,
  total_price: 3000,
  currency: 'ZAR',
  status: 'confirmed',
  balance_due_date: '2026-05-28',
  check_in: '2026-06-01',
  guest: { first_name: 'John', last_name: 'Doe', email: 'john@test.com', phone: '+2782123' },
  room: { name: 'Room 1' },
};

const mockProperty = {
  id: 'prop-1',
  name: 'Seaside Lodge',
  address_line1: '10 Beach Road',
  city: 'Cape Town',
  province: 'Western Cape',
  postal_code: '8000',
  email: 'info@seaside.co.za',
  phone: '+2721123',
  timezone: 'Africa/Johannesburg',
  vat_number: '4123456789',
};

describe('InvoicesService', () => {
  let service: InvoicesService;
  let invoicesRepo: ReturnType<typeof mockRepo>;
  let paymentsRepo: ReturnType<typeof mockRepo>;
  let bookingsRepo: ReturnType<typeof mockRepo>;
  let propertiesRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    invoicesRepo = mockRepo();
    paymentsRepo = mockRepo();
    bookingsRepo = mockRepo();
    propertiesRepo = mockRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicesService,
        { provide: getRepositoryToken(Invoice), useValue: invoicesRepo },
        { provide: getRepositoryToken(Payment), useValue: paymentsRepo },
        { provide: getRepositoryToken(Booking), useValue: bookingsRepo },
        { provide: getRepositoryToken(Property), useValue: propertiesRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: EventEmitter2, useValue: mockEventEmitter },
      ],
    }).compile();

    service = module.get<InvoicesService>(InvoicesService);
    jest.clearAllMocks();
    fakeManager.getRepository.mockReturnValue(invoicesRepo);
  });

  describe('generateInvoice', () => {
    beforeEach(() => {
      folioRows = [];
      paymentRows = [];
      sequences = {};
      invoicesRepo.findOne.mockResolvedValue(null);
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      propertiesRepo.findOne.mockResolvedValue(mockProperty);
    });

    it('stores an ex-VAT subtotal, 15/115 VAT and a gross total', async () => {
      const result = await service.generateInvoice('prop-1', 'booking-1');

      expect(result.invoice_number).toMatch(/^INV-\d{4}-0001$/);
      expect(result.invoice_type).toBe(InvoiceType.TAX_INVOICE);
      expect(result.total).toBe(3000);
      expect(result.vat_amount).toBe(391.3);
      expect(result.subtotal).toBe(2608.7);
      expect(result.subtotal + result.vat_amount).toBeCloseTo(result.total, 2);
      expect(result.status).toBe(InvoiceStatus.ISSUED);
      expect(result.guest_details.name).toBe('John Doe');
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.INVOICE_GENERATED,
        expect.anything(),
      );
    });

    it('includes folio charges and subtracts discounts', async () => {
      folioRows = [
        { booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '70.00', description: 'Minibar', amount: '35', quantity: 2 },
        { booking_id: 'booking-1', category: 'discount', is_credit: true, total: '100.00', description: 'Goodwill', amount: '100', quantity: 1 },
      ];

      const result = await service.generateInvoice('prop-1', 'booking-1');

      expect(result.total).toBe(2970);
      expect(result.line_items).toHaveLength(3);
      expect(result.line_items[2].total).toBe(-100);
    });

    it('marks PAID when payments cover the total (folio payment mirrors are not double counted)', async () => {
      paymentRows = [{ booking_id: 'booking-1', amount: '3000', status: 'completed', payment_type: 'full' }];
      folioRows = [{ booking_id: 'booking-1', category: 'payment', is_credit: true, total: '3000.00' }];

      const result = await service.generateInvoice('prop-1', 'booking-1');

      expect(result.status).toBe(InvoiceStatus.PAID);
      expect(result.amount_paid).toBe(3000);
      expect(result.total).toBe(3000);
    });

    it('marks PARTIALLY_PAID and excludes refund and voided rows from amount_paid', async () => {
      paymentRows = [
        { booking_id: 'booking-1', amount: '1500', status: 'completed', payment_type: 'deposit' },
        { booking_id: 'booking-1', amount: '500', status: 'completed', payment_type: 'refund' },
        { booking_id: 'booking-1', amount: '900', status: 'voided', payment_type: 'balance' },
      ];

      const result = await service.generateInvoice('prop-1', 'booking-1');

      expect(result.status).toBe(InvoiceStatus.PARTIALLY_PAID);
      expect(result.amount_paid).toBe(1500);
    });

    it('generates without VAT when includeVat=false', async () => {
      const result = await service.generateInvoice('prop-1', 'booking-1', { includeVat: false });

      expect(result.vat_rate).toBe(0);
      expect(result.vat_amount).toBe(0);
      expect(result.subtotal).toBe(3000);
    });

    it('charges no VAT when the property is not VAT-registered, even if asked to', async () => {
      propertiesRepo.findOne.mockResolvedValue({ ...mockProperty, vat_number: null });
      const result = await service.generateInvoice('prop-1', 'booking-1', { includeVat: true });
      expect([result.vat_rate, result.vat_amount, result.subtotal]).toEqual([0, 0, result.total]);
    });

    it('returns the existing active tax invoice instead of creating another', async () => {
      invoicesRepo.findOne.mockResolvedValue({
        id: 'inv-9',
        invoice_number: 'INV-2026-0009',
        status: InvoiceStatus.ISSUED,
        invoice_type: InvoiceType.TAX_INVOICE,
      });

      const result = await service.generateInvoice('prop-1', 'booking-1');

      expect(result.invoice_number).toBe('INV-2026-0009');
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });

    it('issues a new invoice when the previous one was cancelled', async () => {
      invoicesRepo.findOne.mockResolvedValue({ id: 'inv-9', status: InvoiceStatus.CANCELLED });
      const result = await service.generateInvoice('prop-1', 'booking-1');
      expect(result.invoice_number).toMatch(/^INV-/);
    });

    it('rejects cancelled bookings', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: 'cancelled' });
      await expect(service.generateInvoice('prop-1', 'booking-1')).rejects.toThrow(BadRequestException);
    });

    it('rejects bookings with no charges', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, total_price: 0 });
      await expect(service.generateInvoice('prop-1', 'booking-1')).rejects.toThrow(/no charges/);
    });

    it('allocates unique gap-free numbers under concurrent generation', async () => {
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((i) => service.generateInvoice('prop-1', 'booking-' + i)),
      );
      const seqs = results.map((r) => Number(r.invoice_number.split('-')[2])).sort((a, b) => a - b);
      expect(seqs).toEqual([1, 2, 3, 4, 5]);
      expect(new Set(results.map((r) => r.invoice_number)).size).toBe(5);
    });

    it('keeps sequences per property and never touches the CN counter', async () => {
      const inv = await service.generateInvoice('prop-1', 'booking-1');
      const other = await service.generateInvoice('prop-2', 'booking-2');
      expect(inv.invoice_number.split('-')[2]).toBe('0001');
      expect(other.invoice_number.split('-')[2]).toBe('0001');
      expect(Object.keys(sequences).filter((k) => k.endsWith('|INV'))).toHaveLength(2);
      expect(Object.keys(sequences).filter((k) => k.endsWith('|CN'))).toHaveLength(0);
    });

    it('throws when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await expect(service.generateInvoice('prop-1', 'nope')).rejects.toThrow(NotFoundException);
    });

    it('throws when property not found', async () => {
      propertiesRepo.findOne.mockResolvedValue(null);
      await expect(service.generateInvoice('prop-1', 'booking-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('handleBookingCheckedOut', () => {
    it('surfaces an invoice failure as an event instead of swallowing it', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await service.handleBookingCheckedOut({ bookingId: 'b1', propertyId: 'prop-1' });
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.INVOICE_FAILED,
        expect.objectContaining({ bookingId: 'b1', propertyId: 'prop-1' }),
      );
    });
  });

  describe('sendInvoiceEmail', () => {
    it('emits invoice.send_requested with the invoice details', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      propertiesRepo.findOne.mockResolvedValue(mockProperty);
      invoicesRepo.find.mockResolvedValue([
        {
          id: 'inv-1',
          invoice_number: 'INV-2026-0001',
          invoice_type: InvoiceType.TAX_INVOICE,
          status: InvoiceStatus.ISSUED,
          total: 3000,
          currency: 'ZAR',
          due_date: '2026-05-28',
          guest_details: { name: 'John Doe' },
        },
      ]);

      const result = await service.sendInvoiceEmail('prop-1', 'booking-1');

      expect(result.success).toBe(true);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.INVOICE_SEND_REQUESTED,
        expect.objectContaining({ invoiceNumber: 'INV-2026-0001', toEmail: 'john@test.com' }),
      );
    });

    it('rejects when the guest has no email', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, guest: { first_name: 'A', last_name: 'B' } });
      await expect(service.sendInvoiceEmail('prop-1', 'booking-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('getInvoice', () => {
    it('should return an invoice by id', async () => {
      invoicesRepo.findOne.mockResolvedValue({ id: 'inv-1', invoice_number: 'INV-2026-0001' });

      const result = await service.getInvoice('inv-1', 'prop-1');
      expect(result.invoice_number).toBe('INV-2026-0001');
    });

    it('should throw when invoice not found', async () => {
      invoicesRepo.findOne.mockResolvedValue(null);

      await expect(service.getInvoice('nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getInvoiceForBooking', () => {
    it('prefers the active tax invoice over a newer credit note', async () => {
      invoicesRepo.find.mockResolvedValue([
        { id: 'cn', invoice_type: InvoiceType.CREDIT_NOTE, status: InvoiceStatus.ISSUED },
        { id: 'inv', invoice_type: InvoiceType.TAX_INVOICE, status: InvoiceStatus.ISSUED },
      ]);
      const result = await service.getInvoiceForBooking('booking-1', 'prop-1');
      expect(result.id).toBe('inv');
    });
  });

  describe('getInvoiceByNumber (public, B2)', () => {
    const fullInvoice = {
      id: 'inv-1',
      invoice_number: 'INV-2026-0001',
      property_id: 'prop-1',
      booking_id: 'booking-1',
      invoice_type: InvoiceType.TAX_INVOICE,
      status: InvoiceStatus.ISSUED,
      subtotal: '2608.70',
      vat_rate: '15',
      vat_amount: '391.30',
      total: '3000.00',
      amount_paid: '0',
      currency: 'ZAR',
      notes: 'internal note',
      line_items: [{ description: 'Room', quantity: 3, unit_price: 1000, total: 3000 }],
      guest_details: { name: 'John Doe', email: 'john@test.com', phone: '+27' },
      booking: {
        id: 'booking-1',
        reference_number: 'POS-2026-0001',
        guest: { id: 'g1', email: 'John@Test.com', id_number: '8001015009087' },
      },
    };

    it('scopes the lookup to the property slug and returns a minimal DTO', async () => {
      propertiesRepo.findOne.mockResolvedValue({ id: 'prop-1', slug: 'seaside' });
      invoicesRepo.findOne.mockResolvedValue(fullInvoice);

      const result: any = await service.getInvoiceByNumber('INV-2026-0001', 'john@test.com', 'seaside');

      expect(propertiesRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'seaside' } }),
      );
      expect(invoicesRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { invoice_number: 'INV-2026-0001', property_id: 'prop-1' } }),
      );
      expect(result.invoiceNumber).toBe('INV-2026-0001');
      expect(result.total).toBe(3000);
      expect(result.bookingReference).toBe('POS-2026-0001');
      const json = JSON.stringify(result);
      expect(json).not.toContain('8001015009087');
      expect(json).not.toContain('internal note');
      expect(result.id).toBeUndefined();
      expect(result.booking).toBeUndefined();
      expect(result.guest).toEqual({ name: 'John Doe', email: 'john@test.com' });
    });

    it('404s for an unknown property slug', async () => {
      propertiesRepo.findOne.mockResolvedValue(null);
      await expect(
        service.getInvoiceByNumber('INV-2026-0001', 'john@test.com', 'nope'),
      ).rejects.toThrow(NotFoundException);
      expect(invoicesRepo.findOne).not.toHaveBeenCalled();
    });

    it('404s when the email does not match', async () => {
      propertiesRepo.findOne.mockResolvedValue({ id: 'prop-1', slug: 'seaside' });
      invoicesRepo.findOne.mockResolvedValue(fullInvoice);
      await expect(
        service.getInvoiceByNumber('INV-2026-0001', 'other@test.com', 'seaside'),
      ).rejects.toThrow(NotFoundException);
    });

    it('404s when the invoice is not in that property', async () => {
      propertiesRepo.findOne.mockResolvedValue({ id: 'prop-2', slug: 'other' });
      invoicesRepo.findOne.mockResolvedValue(null);
      await expect(
        service.getInvoiceByNumber('INV-2026-0001', 'john@test.com', 'other'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancelInvoice', () => {
    it('should cancel an issued invoice', async () => {
      invoicesRepo.findOne.mockResolvedValue({ id: 'inv-1', status: InvoiceStatus.ISSUED });
      invoicesRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.cancelInvoice('inv-1', 'prop-1');

      expect(result.status).toBe(InvoiceStatus.CANCELLED);
    });

    it('should throw when invoice is already cancelled', async () => {
      invoicesRepo.findOne.mockResolvedValue({ id: 'inv-1', status: InvoiceStatus.CANCELLED });

      await expect(service.cancelInvoice('inv-1', 'prop-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('generateCreditNote', () => {
    let originals: any[];
    let priorCredits: any[];
    beforeEach(() => {
      sequences = {};
      originals = [
        { id: 'inv-1', invoice_number: 'INV-2026-0001', total: 3000, vat_rate: '15.00', status: InvoiceStatus.PAID, invoice_type: InvoiceType.TAX_INVOICE },
      ];
      priorCredits = [];
      const qb: any = {
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn(async () => originals),
      };
      fakeManager.getRepository.mockReturnValue({
        createQueryBuilder: jest.fn(() => qb),
        find: jest.fn(async () => priorCredits),
      });
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      propertiesRepo.findOne.mockResolvedValue(mockProperty);
    });

    it('issues a CN number from its own sequence with an ex-VAT subtotal', async () => {
      const result = await service.generateCreditNote('prop-1', 'booking-1', 500);

      expect(result.invoice_number).toMatch(/^CN-\d{4}-0001$/);
      expect(result.invoice_type).toBe(InvoiceType.CREDIT_NOTE);
      expect(result.total).toBe(500);
      expect(result.vat_amount).toBe(65.22);
      expect(result.subtotal).toBe(434.78);
      expect(Object.keys(sequences).every((k) => k.endsWith('|CN'))).toBe(true);
      expect(result.line_items[0].description).toContain('Refund');
    });

    it('credits no VAT when the invoice charged none', async () => {
      originals[0].vat_rate = '0.00';
      const result = await service.generateCreditNote('prop-1', 'booking-1', 500);
      expect([result.vat_rate, result.vat_amount, result.subtotal]).toEqual([0, 0, 500]);
    });

    it.each([0, -500, NaN])('rejects amount %p', async (amt) => {
      await expect(service.generateCreditNote('prop-1', 'booking-1', amt as number)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects a credit above invoice total minus prior credits', async () => {
      priorCredits = [{ total: 2800, status: InvoiceStatus.ISSUED }];
      await expect(service.generateCreditNote('prop-1', 'booking-1', 300)).rejects.toThrow(
        /exceeds the creditable amount/,
      );
      await expect(service.generateCreditNote('prop-1', 'booking-1', 200)).resolves.toBeDefined();
    });

    it('ignores cancelled credit notes when computing the cap', async () => {
      priorCredits = [{ total: 2800, status: InvoiceStatus.CANCELLED }];
      await expect(service.generateCreditNote('prop-1', 'booking-1', 3000)).resolves.toBeDefined();
    });

    it('rejects when there is no invoice to credit', async () => {
      originals = [];
      await expect(service.generateCreditNote('prop-1', 'booking-1', 100)).rejects.toThrow(BadRequestException);
    });

    it('throws when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await expect(service.generateCreditNote('prop-1', 'nope', 500)).rejects.toThrow(NotFoundException);
    });
  });

  describe('listInvoices', () => {
    it('should return paginated invoices', async () => {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[{ id: 'inv-1' }], 1]),
      };
      invoicesRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.listInvoices('prop-1', { page: 1 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });
  });
});
