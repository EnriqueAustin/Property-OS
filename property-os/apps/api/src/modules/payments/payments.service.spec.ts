import { DataSource } from 'typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PaymentsService } from './payments.service';
import { Payment, PaymentProvider, PaymentStatus, PaymentType } from './entities/payment.entity';
import { PaymentSettings } from './entities/payment-settings.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import { PAYMENT_EVENTS } from './events/payment.events';
import { PayfastUnreachableError, buildPayfastRedirectUrl, verifyPayfastSignature } from './utils/payfast.util';

// Keep the real signature / URL helpers, but stub the server-to-server
// validation call so tests don't hit the network.
jest.mock('./utils/payfast.util', () => {
  const actual = jest.requireActual('./utils/payfast.util');
  return { ...actual, validatePayfastItn: jest.fn() };
});
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { validatePayfastItn } = require('./utils/payfast.util');
const mockValidateItn = validatePayfastItn as jest.Mock;

const crypto = require('crypto');

function signItn(body: Record<string, string>, passphrase: string): string {
  // Written out again from PayFast's rules (posted order, blanks kept, PHP urlencode) rather than using the app's own helper.
  const php = (v: string) =>
    encodeURIComponent(v).replace(/%20/g, '+').replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const paramString = Object.entries(body)
    .filter(([k]) => k !== 'signature')
    .map(([k, v]) => `${k}=${php(v)}`)
    .join('&');
  return crypto
    .createHash('md5')
    .update(`${paramString}&passphrase=${encodeURIComponent(passphrase)}`)
    .digest('hex');
}

const mockBooking = {
  id: 'booking-1',
  property_id: 'prop-1',
  reference_number: 'POS-2026-0001',
  total_price: 2000,
  nights: 2,
  currency: 'ZAR',
  guest: { first_name: 'John', last_name: 'Doe', email: 'john@example.com' },
};

const mockSettings = {
  property_id: 'prop-1',
  payfast_enabled: true,
  payfast_merchant_id: 'merchant-1',
  payfast_merchant_key: 'key-1',
  payfast_passphrase: 'test-pass',
  payfast_sandbox: true,
  eft_enabled: true,
  eft_bank_name: 'FNB',
  eft_account_holder: 'Test Property',
  eft_account_number: '123456',
  eft_branch_code: '250655',
  eft_account_type: 'cheque',
};

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => data),
  save: jest.fn((data) => ({ id: 'pay-1', ...data })),
  createQueryBuilder: jest.fn(() => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  })),
});

const mockEventEmitter = { emit: jest.fn() };
let ledgerFolio: any[] = [];
let ledgerPayments: any[] = [];
const itnManager = { query: jest.fn(async () => []), createQueryBuilder: jest.fn() };
const mockDataSource = {
  transaction: jest.fn((fn: any) => fn(itnManager)),
  query: jest.fn(async (sql: string) => (sql.includes('FROM folio_items') ? ledgerFolio : ledgerPayments)),
};
const mockConfigService = { get: jest.fn((key: string) => {
  if (key === 'PAYFAST_SANDBOX') return 'true';
  return 'http://localhost:3000';
}) };

describe('PaymentsService', () => {
  let service: PaymentsService;
  let paymentsRepo: ReturnType<typeof mockRepo>;
  let settingsRepo: ReturnType<typeof mockRepo>;
  let bookingsRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    paymentsRepo = mockRepo();
    settingsRepo = mockRepo();
    bookingsRepo = mockRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: getRepositoryToken(Payment), useValue: paymentsRepo },
        { provide: getRepositoryToken(PaymentSettings), useValue: settingsRepo },
        { provide: getRepositoryToken(Booking), useValue: bookingsRepo },
        { provide: getRepositoryToken(Property), useValue: mockRepo() },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: EventEmitter2, useValue: mockEventEmitter },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
    jest.clearAllMocks();
  });

  describe('initiatePayfast', () => {
    it('should create a pending payment and return redirect URL', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      paymentsRepo.save.mockImplementation((data) => ({ id: 'pay-1', ...data }));

      const result = await service.initiatePayfast('prop-1', {
        bookingId: 'booking-1',
        paymentType: PaymentType.FULL,
      });

      expect(result.redirectUrl).toContain('sandbox.payfast.co.za');
      expect(result.amount).toBe(2000);
      expect(result.sandbox).toBe(true);
    });

    it('should throw when PayFast is not enabled', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings, payfast_enabled: false });

      await expect(
        service.initiatePayfast('prop-1', {
          bookingId: 'booking-1',
          paymentType: PaymentType.FULL,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should calculate 50% deposit amount', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      paymentsRepo.save.mockImplementation((data) => ({ id: 'pay-1', ...data }));

      const result = await service.initiatePayfast('prop-1', {
        bookingId: 'booking-1',
        paymentType: PaymentType.DEPOSIT,
      });

      expect(result.amount).toBe(1000);
    });
  });

  describe('handlePayfastItn', () => {
    const basePayment = () => ({
      id: '11111111-1111-4111-8111-111111111111',
      property_id: 'prop-1',
      booking_id: 'booking-1',
      amount: 2000,
      status: PaymentStatus.PENDING,
      provider_data: {},
    });

    const completeItn = () => {
      const body: Record<string, string> = {
        m_payment_id: '11111111-1111-4111-8111-111111111111',
        payment_status: 'COMPLETE',
        pf_payment_id: 'pf-123',
        merchant_id: 'merchant-1',
        amount_gross: '2000.00',
      };
      body.signature = signItn(body, 'test-pass');
      return body;
    };

    it('should atomically complete the payment and emit on a valid COMPLETE ITN', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      const qb = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      itnManager.createQueryBuilder.mockReturnValue(qb as any);

      await service.handlePayfastItn(completeItn(), '127.0.0.1');

      expect(qb.execute).toHaveBeenCalled();
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.COMPLETED,
        expect.anything(),
      );
    });

    it('should reject a bad signature without mutating the payment', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      await service.handlePayfastItn(
        {
          m_payment_id: '11111111-1111-4111-8111-111111111111',
          merchant_id: 'merchant-1',
          signature: 'bad-sig',
          payment_status: 'COMPLETE',
          amount_gross: '2000.00',
        },
        '127.0.0.1',
      );

      expect(paymentsRepo.save).not.toHaveBeenCalled();
      expect(mockEventEmitter.emit).toHaveBeenCalledTimes(1);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(PAYMENT_EVENTS.UNMATCHED, expect.anything());
    });

    it('should reject an amount mismatch even with a valid signature', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      const body: Record<string, string> = {
        m_payment_id: '11111111-1111-4111-8111-111111111111',
        payment_status: 'COMPLETE',
        pf_payment_id: 'pf-123',
        merchant_id: 'merchant-1',
        amount_gross: '1.00', // R1 vs R2000 expected
      };
      body.signature = signItn(body, 'test-pass');

      await service.handlePayfastItn(body, '127.0.0.1');

      expect(paymentsRepo.save).not.toHaveBeenCalled();
      expect(itnManager.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockEventEmitter.emit).toHaveBeenCalledTimes(1);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(PAYMENT_EVENTS.UNMATCHED, expect.anything());
    });

    it('asks PayFast to resend when it could not be reached to check', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockRejectedValue(new PayfastUnreachableError('timeout'));

      await expect(service.handlePayfastItn(completeItn(), '127.0.0.1')).rejects.toMatchObject({ status: 503 });
      expect(itnManager.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('ignores a notification addressed to another merchant', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);
      const body = { ...completeItn(), merchant_id: 'someone-else' };
      body.signature = signItn(body, 'test-pass');

      await service.handlePayfastItn(body, '127.0.0.1');

      expect(itnManager.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockEventEmitter.emit).not.toHaveBeenCalled();
    });

    it('should not re-emit when the payment is already COMPLETED (replay)', async () => {
      paymentsRepo.findOne.mockResolvedValue({
        ...basePayment(),
        status: PaymentStatus.COMPLETED,
      });
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      await service.handlePayfastItn(completeItn(), '127.0.0.1');

      expect(itnManager.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockEventEmitter.emit).not.toHaveBeenCalled();
    });

    it('should not complete when a concurrent ITN already won the update', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      const qb = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      };
      itnManager.createQueryBuilder.mockReturnValue(qb as any);

      await service.handlePayfastItn(completeItn(), '127.0.0.1');

      expect(mockEventEmitter.emit).not.toHaveBeenCalled();
    });

    it('should reject when PayFast server validation fails', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(false);

      await service.handlePayfastItn(completeItn(), '127.0.0.1');

      expect(paymentsRepo.save).not.toHaveBeenCalled();
      expect(itnManager.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockEventEmitter.emit).not.toHaveBeenCalled();
    });

    it('should mark FAILED on a valid FAILED ITN', async () => {
      paymentsRepo.findOne.mockResolvedValue(basePayment());
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      mockValidateItn.mockResolvedValue(true);

      const body: Record<string, string> = {
        m_payment_id: '11111111-1111-4111-8111-111111111111',
        payment_status: 'FAILED',
        pf_payment_id: 'pf-123',
        merchant_id: 'merchant-1',
        amount_gross: '2000.00',
      };
      body.signature = signItn(body, 'test-pass');

      await service.handlePayfastItn(body, '127.0.0.1');

      expect(paymentsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: PaymentStatus.FAILED }),
      );
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.FAILED,
        expect.anything(),
      );
    });
  });

  describe('confirmEft', () => {
    it('should confirm an EFT payment', async () => {
      const payment = {
        id: 'pay-1',
        property_id: 'prop-1',
        booking_id: 'booking-1',
        amount: 2000,
        status: PaymentStatus.PENDING,
      };
      paymentsRepo.findOne.mockResolvedValue(payment);

      const result = await service.confirmEft('pay-1', 'prop-1', 'user-1', {});

      expect(result.status).toBe(PaymentStatus.COMPLETED);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        PAYMENT_EVENTS.COMPLETED,
        expect.anything(),
      );
    });

    it('should reject confirming a non-pending payment', async () => {
      paymentsRepo.findOne.mockResolvedValue({
        id: 'pay-1',
        property_id: 'prop-1',
        status: PaymentStatus.COMPLETED,
      });

      await expect(
        service.confirmEft('pay-1', 'prop-1', 'user-1', {}),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getBookingPaymentSummary', () => {
    it('should calculate correct balance from the shared ledger', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      const rows = [
        { booking_id: 'booking-1', amount: '1000', status: 'completed', payment_type: 'deposit' },
        { booking_id: 'booking-1', amount: '500', status: 'completed', payment_type: 'refund' },
        { booking_id: 'booking-1', amount: '200', status: 'pending', payment_type: 'full' },
      ];
      paymentsRepo.find.mockResolvedValue(rows);
      ledgerFolio = [];
      ledgerPayments = rows;

      const result = await service.getBookingPaymentSummary('booking-1', 'prop-1');

      expect(result.totalOwed).toBe(2000);
      expect(result.totalPaid).toBe(1000);
      expect(result.totalRefunded).toBe(500);
      expect(result.balance).toBe(1500);
      expect(result.fullyPaid).toBe(false);
    });

    it('includes folio charges and discounts and ignores folio payment mirrors', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      paymentsRepo.find.mockResolvedValue([]);
      ledgerFolio = [
        { booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '70.10' },
        { booking_id: 'booking-1', category: 'laundry', is_credit: false, total: '120.20' },
        { booking_id: 'booking-1', category: 'discount', is_credit: true, total: '50.00' },
        { booking_id: 'booking-1', category: 'payment', is_credit: true, total: '999.00' },
      ];
      ledgerPayments = [];

      const result = await service.getBookingPaymentSummary('booking-1', 'prop-1');

      expect(result.totalOwed).toBe(2140.3);
      expect(result.balance).toBe(2140.3);
    });
  });

  describe('recordManualPayment', () => {
    const dto = (over: any = {}) => ({
      bookingId: 'booking-1',
      amount: 500,
      paymentType: PaymentType.BALANCE,
      provider: PaymentProvider.CASH,
      ...over,
    });
    beforeEach(() => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      ledgerFolio = [];
      ledgerPayments = [];
    });

    it('records a payment within the balance', async () => {
      const result = await service.recordManualPayment('prop-1', 'user-1', dto() as any);
      expect(result.amount).toBe(500);
      expect(result.status).toBe(PaymentStatus.COMPLETED);
    });

    it.each([0, -50, NaN])('rejects amount %p', async (amount) => {
      await expect(service.recordManualPayment('prop-1', 'user-1', dto({ amount }) as any)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects a payment above the outstanding balance', async () => {
      await expect(
        service.recordManualPayment('prop-1', 'user-1', dto({ amount: 99999 }) as any),
      ).rejects.toThrow(/exceeds the outstanding balance/);
    });

    it('allows an overpayment only with allowOverpayment', async () => {
      const result = await service.recordManualPayment(
        'prop-1',
        'user-1',
        dto({ amount: 2500, allowOverpayment: true }) as any,
      );
      expect(result.amount).toBe(2500);
    });

    it('counts prior payments and folio charges when bounding', async () => {
      ledgerPayments = [{ booking_id: 'booking-1', amount: '1900', status: 'completed', payment_type: 'deposit' }];
      ledgerFolio = [{ booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '100' }];
      // balance = 2000 + 100 - 1900 = 200
      await expect(service.recordManualPayment('prop-1', 'user-1', dto({ amount: 200 }) as any)).resolves.toBeDefined();
      await expect(service.recordManualPayment('prop-1', 'user-1', dto({ amount: 200.01 }) as any)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('does not accept refund type through the manual payment endpoint', async () => {
      await expect(
        service.recordManualPayment('prop-1', 'user-1', dto({ paymentType: PaymentType.REFUND }) as any),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('W1 fixes (C4, C11, B3, B16, C10)', () => {
    beforeEach(() => {
      ledgerFolio = [];
      ledgerPayments = [];
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      paymentsRepo.save.mockImplementation((data) => ({ id: 'pay-1', ...data }));
    });

    it('C4: balance charges the outstanding ledger balance incl. folio charges', async () => {
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      ledgerFolio = [{ booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '150.00' }];
      ledgerPayments = [{ booking_id: 'booking-1', payment_type: 'deposit', status: 'completed', amount: '1000.00' }];
      const result = await service.initiatePayfast('prop-1', {
        bookingId: 'booking-1',
        paymentType: PaymentType.BALANCE,
      });
      expect(result.amount).toBe(1150);
    });

    it('C4: balance is rejected when nothing is outstanding', async () => {
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      ledgerPayments = [{ booking_id: 'booking-1', payment_type: 'full', status: 'completed', amount: '2000.00' }];
      await expect(
        service.initiatePayfast('prop-1', { bookingId: 'booking-1', paymentType: PaymentType.BALANCE }),
      ).rejects.toThrow(BadRequestException);
    });

    it('C11: snapscan with SnapScan disabled is a clean 400', async () => {
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings, snapscan_enabled: false });
      await expect(
        service.initiateSnapscan('prop-1', { bookingId: 'booking-1', paymentType: PaymentType.BALANCE }),
      ).rejects.toThrow(BadRequestException);
    });

    it('C11: opens SnapScan directly on the PayFast page', async () => {
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings, snapscan_enabled: true });
      const result = await service.initiateSnapscan('prop-1', {
        bookingId: 'booking-1',
        paymentType: PaymentType.BALANCE,
      });
      expect(result.amount).toBe(2000);
      expect(new URL(result.redirectUrl).searchParams.get('payment_method')).toBe('ss');
    });

    it('refuses to switch on a payment method guests could not use', async () => {
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings, payfast_merchant_key: null });
      await expect(service.updateSettings('prop-1', { payfastEnabled: true })).rejects.toThrow('merchant key');
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings, eft_account_number: ' ' });
      await expect(service.updateSettings('prop-1', { eftEnabled: true })).rejects.toThrow('account number');
      expect(settingsRepo.save).not.toHaveBeenCalled();
    });

    it('B16: return/cancel go to /pay/{ref}?status=…, notify_url has the /api prefix', async () => {
      settingsRepo.findOne.mockResolvedValue(mockSettings);
      const result = await service.initiatePayfast('prop-1', {
        bookingId: 'booking-1',
        paymentType: PaymentType.FULL,
      });
      const url = new URL(result.redirectUrl);
      expect(url.searchParams.get('return_url')).toBe('http://localhost:3000/pay/POS-2026-0001?status=success');
      expect(url.searchParams.get('cancel_url')).toBe('http://localhost:3000/pay/POS-2026-0001?status=cancelled');
      expect(url.searchParams.get('notify_url')).toBe('http://localhost:3000/api/payments/payfast/itn');
    });

    it('B3: updateSettings returns masked secrets', async () => {
      settingsRepo.findOne.mockResolvedValue({ ...mockSettings });
      settingsRepo.save.mockImplementation((d) => d);
      const result: any = await service.updateSettings('prop-1', {
        payfastMerchantKey: 'supersecretkey99',
        payfastPassphrase: 'my-passphrase',
      } as any);
      expect(JSON.stringify(result)).not.toContain('supersecretkey99');
      expect(JSON.stringify(result)).not.toContain('my-passphrase');
      expect(result.payfast_passphrase).toBe('********');
    });

    it('C10: payment link is emailed to the guest and the URL returned', async () => {
      const send = jest.fn().mockResolvedValue({ success: true });
      (service as any).emailProvider = { send };
      const result = await service.generatePaymentLink('prop-1', 'booking-1');
      expect(result.paymentUrl).toBe('http://localhost:3000/pay/POS-2026-0001');
      expect(result.emailed).toBe(true);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: 'john@example.com' }));
    });

    it('does not claim the link was emailed when email is not set up', async () => {
      (service as any).emailProvider = { send: jest.fn().mockResolvedValue({ success: false, error: 'no key' }) };
      expect((await service.generatePaymentLink('prop-1', 'booking-1')).emailed).toBe(false);
    });

    it('C10: an email failure still returns the link', async () => {
      (service as any).emailProvider = { send: jest.fn().mockRejectedValue(new Error('down')) };
      const result = await service.generatePaymentLink('prop-1', 'booking-1');
      expect(result.emailed).toBe(false);
      expect(result.paymentUrl).toContain('/pay/POS-2026-0001');
    });
  });
});

describe('PayFast Utilities', () => {
  describe('verifyPayfastSignature', () => {
    it('should verify a valid signature', () => {
      const data: Record<string, string> = {
        merchant_id: 'test-merchant',
        amount: '100.00',
      };
      const crypto = require('crypto');
      const paramString = 'merchant_id=test-merchant&amount=100.00';
      const sig = crypto.createHash('md5')
        .update(`${paramString}&passphrase=${encodeURIComponent('secret')}`)
        .digest('hex');
      data.signature = sig;

      expect(verifyPayfastSignature(data, 'secret')).toBe(true);
    });

    it('should reject an invalid signature', () => {
      expect(
        verifyPayfastSignature(
          { merchant_id: 'test', amount: '100', signature: 'wrong' },
          'secret',
        ),
      ).toBe(false);
    });

    it('should reject when signature is missing', () => {
      expect(verifyPayfastSignature({ merchant_id: 'test' }, null)).toBe(false);
    });
  });

  describe('buildPayfastRedirectUrl', () => {
    it('should build sandbox URL when sandbox is true', () => {
      const result = buildPayfastRedirectUrl(
        {
          merchant_id: 'mid',
          merchant_key: 'mkey',
          return_url: 'http://r',
          cancel_url: 'http://c',
          notify_url: 'http://n',
          name_first: 'John',
          name_last: 'Doe',
          email_address: 'j@d.com',
          m_payment_id: 'p1',
          amount: '100.00',
          item_name: 'Test',
        },
        'pass',
        true,
      );

      expect(result.url).toContain('sandbox.payfast.co.za');
      expect(result.signature).toBeTruthy();
    });

    it('should build live URL when sandbox is false', () => {
      const result = buildPayfastRedirectUrl(
        {
          merchant_id: 'mid',
          merchant_key: 'mkey',
          return_url: 'http://r',
          cancel_url: 'http://c',
          notify_url: 'http://n',
          name_first: 'John',
          name_last: 'Doe',
          email_address: 'j@d.com',
          m_payment_id: 'p1',
          amount: '100.00',
          item_name: 'Test',
        },
        null,
        false,
      );

      expect(result.url).toContain('www.payfast.co.za');
    });
  });
});
