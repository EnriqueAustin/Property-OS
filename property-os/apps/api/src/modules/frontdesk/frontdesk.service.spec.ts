import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FrontdeskService } from './frontdesk.service';
import { FolioItem, FolioCategory } from './entities/folio-item.entity';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { Payment, PaymentStatus } from '../payments/entities/payment.entity';
import { AuditService } from '../audit/audit.service';
import { BOOKING_EVENTS } from '../bookings/events/booking.events';
import { PAYMENT_EVENTS } from '../payments/events/payment.events';
import { Refund, RefundStatus } from '../payments/entities/refund.entity';
import { InventoryService } from '../inventory/inventory.service';
import { PricingService } from '../pricing/pricing.service';

// Pricing engine stubs: by default the target room prices at its base_price.
const mockInventory = {
  getEffectivePrice: jest.fn(async () => Number(targetRoom?.base_price ?? 0)),
  getDerivedPrice: jest.fn(async (_rt: string, base: number) => ({ price: base, derivation: null })),
};
const mockPricing = {
  calculatePrice: jest.fn(async (_p: string, _rt: string, base: number) => ({ price: base, appliedRules: [] })),
};

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => data),
  save: jest.fn((data) => ({ id: 'item-1', ...data })),
  remove: jest.fn(),
});

let folioRows: any[] = [];
let paymentRows: any[] = [];
let tz = 'Africa/Johannesburg';
let targetRoom: any;
let currentRoom: any;
let availabilityRows: any[];

const fakeManager: any = {
  query: jest.fn(async (sql: string, _params: any[] = []) => {
    if (sql.includes('FROM folio_items')) return folioRows;
    if (sql.includes('FROM payments')) return paymentRows;
    if (sql.includes('SELECT timezone')) return [{ timezone: tz }];
    if (sql.includes('FROM rooms r') && sql.includes('r.property_id')) return targetRoom ? [targetRoom] : [];
    if (sql.includes('FROM rooms r')) return [currentRoom];
    if (sql.includes('FROM room_availability')) return availabilityRows;
    return [];
  }),
  create: jest.fn((_e: any, data: any) => data),
  save: jest.fn(async (_e: any, data: any) => ({ id: 'saved-1', ...data })),
  update: jest.fn(async () => ({})),
  findOne: jest.fn(),
};
const mockDataSource: any = {
  query: fakeManager.query,
  transaction: jest.fn(async (...args: any[]) => args[args.length - 1](fakeManager)),
};
const mockAudit = { log: jest.fn() };
const mockEvents = { emit: jest.fn() };

const mockBooking = (overrides: any = {}) => ({
  id: 'booking-1',
  property_id: 'prop-1',
  room_id: 'room-1',
  reference_number: 'POS-001',
  check_in: '2026-06-01',
  check_out: '2026-06-03',
  nights: 2,
  guest_count: 2,
  total_price: '2000',
  nightly_rate: '1000',
  currency: 'ZAR',
  status: BookingStatus.CONFIRMED,
  guest: { first_name: 'John', last_name: 'Doe', phone: '+27821234567' },
  room: { name: 'Room 1', room_type: { name: 'Deluxe' } },
  expected_arrival_time: '14:00',
  online_check_in_completed: false,
  special_requests: null,
  ...overrides,
});

const mockFolioItem = (overrides: Partial<FolioItem> = {}): FolioItem =>
  ({
    id: 'item-1',
    booking_id: 'booking-1',
    property_id: 'prop-1',
    category: FolioCategory.MINIBAR,
    description: 'Minibar',
    amount: 35,
    quantity: 2,
    total: 70,
    is_credit: false,
    posted_by: 'system',
    notes: null,
    payment_id: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    created_at: new Date(),
    ...overrides,
  }) as any;

const OWNER = { userId: 'u-owner', email: 'o@x.co', role: 'owner' };
const STAFF = { userId: 'u-staff', email: 's@x.co', role: 'staff' };

describe('FrontdeskService', () => {
  let service: FrontdeskService;
  let folioRepo: ReturnType<typeof mockRepo>;
  let bookingsRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    folioRepo = mockRepo();
    bookingsRepo = mockRepo();
    folioRows = [];
    paymentRows = [];
    tz = 'Africa/Johannesburg';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FrontdeskService,
        { provide: getRepositoryToken(FolioItem), useValue: folioRepo },
        { provide: getRepositoryToken(Booking), useValue: bookingsRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: AuditService, useValue: mockAudit },
        { provide: EventEmitter2, useValue: mockEvents },
        { provide: InventoryService, useValue: mockInventory },
        { provide: PricingService, useValue: mockPricing },
      ],
    }).compile();

    service = module.get<FrontdeskService>(FrontdeskService);
    jest.clearAllMocks();
  });

  afterEach(() => jest.useRealTimers());

  // =========================================================================
  // getTodayBoard
  // =========================================================================

  describe('getTodayBoard', () => {
    it('returns arrivals, departures and in-house with summaries', async () => {
      bookingsRepo.find
        .mockResolvedValueOnce([mockBooking()])
        .mockResolvedValueOnce([mockBooking({ id: 'booking-2', status: BookingStatus.CHECKED_IN })])
        .mockResolvedValueOnce([mockBooking({ id: 'booking-3', status: BookingStatus.CHECKED_IN })]);

      const result = await service.getTodayBoard('prop-1');

      expect(result.arrivals).toHaveLength(1);
      expect(result.departures).toHaveLength(1);
      expect(result.inHouse).toHaveLength(1);
      expect(result.summary.inHouseCount).toBe(1);
    });

    it('balance equals room total + folio charges - discounts - payments (mirrors ignored)', async () => {
      bookingsRepo.find.mockResolvedValueOnce([mockBooking()]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      folioRows = [
        { booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '70.10' },
        { booking_id: 'booking-1', category: 'discount', is_credit: true, total: '10.00' },
        { booking_id: 'booking-1', category: 'deposit', is_credit: true, total: '500.00' },
      ];
      paymentRows = [{ booking_id: 'booking-1', amount: '500', status: 'completed', payment_type: 'deposit' }];

      const result = await service.getTodayBoard('prop-1');

      expect(result.arrivals[0].balance).toBe(1560.1); // 2000 + 70.10 - 10 - 500, no float noise
    });

    it('returns balance equal to the booking total when nothing else is posted', async () => {
      bookingsRepo.find.mockResolvedValueOnce([mockBooking()]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      const result = await service.getTodayBoard('prop-1');
      expect(result.arrivals[0].balance).toBe(2000);
    });

    it('uses the property timezone for the date (SAST is ahead of UTC)', async () => {
      jest.useFakeTimers({ doNotFake: ['setTimeout'] }).setSystemTime(new Date('2026-10-14T23:30:00Z')); // 01:30 on the 15th in Johannesburg
      bookingsRepo.find.mockResolvedValue([]);
      const result = await service.getTodayBoard('prop-1');
      expect(result.date).toBe('2026-10-15');
    });

    it('flags overdue departures (still checked in after check-out date)', async () => {
      jest.useFakeTimers({ doNotFake: ['setTimeout'] }).setSystemTime(new Date('2026-06-05T08:00:00Z'));
      const overdue = mockBooking({ id: 'b-over', status: BookingStatus.CHECKED_IN, check_out: '2026-06-03' });
      bookingsRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([overdue]);

      const result = await service.getTodayBoard('prop-1');

      expect(result.overdueDepartures).toHaveLength(1);
      expect(result.overdueDepartures[0].overdueDays).toBe(2);
      expect(result.inHouse[0].isOverdue).toBe(true);
      expect(result.summary.overdueCount).toBe(1);
    });
  });

  // =========================================================================
  // getBookingFolio
  // =========================================================================

  describe('getBookingFolio', () => {
    it('summary balance matches the ledger and has no float noise', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking({ total_price: '3202.84' }));
      folioRepo.find.mockResolvedValue([mockFolioItem()]);
      folioRows = [
        { booking_id: 'booking-1', category: 'minibar', is_credit: false, total: '70.00' },
        { booking_id: 'booking-1', category: 'laundry', is_credit: false, total: '120.00' },
      ];
      paymentRows = [
        { booking_id: 'booking-1', amount: '1000', status: 'completed', payment_type: 'deposit' },
        { booking_id: 'booking-1', amount: '500.50', status: 'completed', payment_type: 'balance' },
      ];

      const result = await service.getBookingFolio('booking-1', 'prop-1');

      expect(result.summary.totalCharges).toBe(3392.84);
      expect(result.summary.totalCredits).toBe(1500.5);
      expect(result.summary.balance).toBe(1892.34);
    });

    it('throws when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await expect(service.getBookingFolio('x', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // addFolioItem
  // =========================================================================

  describe('addFolioItem', () => {
    beforeEach(() => bookingsRepo.findOne.mockResolvedValue(mockBooking()));
    const dto = (over: any = {}) => ({
      bookingId: 'booking-1',
      category: FolioCategory.MINIBAR,
      description: 'Minibar',
      amount: 50,
      ...over,
    });

    it('creates a charge with total = amount * quantity in cents', async () => {
      await service.addFolioItem('prop-1', dto({ quantity: 3, amount: 0.1 }) as any, 'u');
      expect(fakeManager.create).toHaveBeenCalledWith(
        FolioItem,
        expect.objectContaining({ total: 0.3, quantity: 3, is_credit: false, posted_by: 'u' }),
      );
    });

    it.each([0, -5, NaN])('rejects amount %p', async (amount) => {
      await expect(service.addFolioItem('prop-1', dto({ amount }) as any)).rejects.toThrow(BadRequestException);
    });

    it('rejects manually posting room charges', async () => {
      await expect(
        service.addFolioItem('prop-1', dto({ category: FolioCategory.ROOM_CHARGE }) as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('a payment line creates a payments row and links it', async () => {
      await service.addFolioItem('prop-1', dto({ category: FolioCategory.PAYMENT, amount: 500 }) as any, 'u', STAFF);

      expect(fakeManager.create).toHaveBeenCalledWith(
        Payment,
        expect.objectContaining({ amount: 500, status: PaymentStatus.COMPLETED, payment_type: 'balance' }),
      );
      expect(fakeManager.create).toHaveBeenCalledWith(
        FolioItem,
        expect.objectContaining({ is_credit: true, payment_id: 'saved-1' }),
      );
      expect(mockEvents.emit).toHaveBeenCalledWith('payment.completed', expect.anything());
    });

    it('a deposit line becomes a deposit-type payment', async () => {
      await service.addFolioItem('prop-1', dto({ category: FolioCategory.DEPOSIT, amount: 200 }) as any);
      expect(fakeManager.create).toHaveBeenCalledWith(Payment, expect.objectContaining({ payment_type: 'deposit' }));
    });

    it('rejects a payment above the outstanding balance unless allowOverpayment', async () => {
      await expect(
        service.addFolioItem('prop-1', dto({ category: FolioCategory.PAYMENT, amount: 99999 }) as any),
      ).rejects.toThrow(/exceeds the outstanding balance/);
      await expect(
        service.addFolioItem(
          'prop-1',
          dto({ category: FolioCategory.PAYMENT, amount: 99999, allowOverpayment: true }) as any,
        ),
      ).resolves.toBeDefined();
    });

    it('rejects a refund larger than what was paid', async () => {
      paymentRows = [{ booking_id: 'booking-1', amount: '300', status: 'completed', payment_type: 'deposit' }];
      await expect(
        service.addFolioItem('prop-1', dto({ category: FolioCategory.REFUND, amount: 301 }) as any),
      ).rejects.toThrow(/exceeds the amount paid/);
      await expect(
        service.addFolioItem('prop-1', dto({ category: FolioCategory.REFUND, amount: 300 }) as any),
      ).resolves.toBeDefined();
    });

    it('records a folio refund in the refunds table and emits payment.refunded (B15)', async () => {
      paymentRows = [
        { id: 'pay-1', booking_id: 'booking-1', amount: '300', status: 'completed', payment_type: 'deposit' },
      ];
      await service.addFolioItem(
        'prop-1',
        dto({ category: FolioCategory.REFUND, amount: 100 }) as any,
        'owner@x.co',
        { userId: 'user-1' },
      );
      expect(fakeManager.create).toHaveBeenCalledWith(
        Refund,
        expect.objectContaining({
          booking_id: 'booking-1',
          original_payment_id: 'pay-1',
          amount: 100,
          status: RefundStatus.COMPLETED,
          approved_by: 'user-1',
        }),
      );
      expect(mockEvents.emit).toHaveBeenCalledWith(PAYMENT_EVENTS.REFUNDED, expect.anything());
    });

    it('rejects a discount larger than the charges', async () => {
      await expect(
        service.addFolioItem('prop-1', dto({ category: FolioCategory.DISCOUNT, amount: 2001 }) as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await expect(service.addFolioItem('prop-1', dto() as any)).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // deleteFolioItem / voidFolioItem
  // =========================================================================

  describe('deleteFolioItem', () => {
    it('removes a charge line and audits it', async () => {
      const existing = mockFolioItem();
      folioRepo.findOne.mockResolvedValue(existing);
      await service.deleteFolioItem('item-1', 'prop-1', STAFF);
      expect(folioRepo.remove).toHaveBeenCalledWith(existing);
      expect(mockAudit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'folio.item_deleted' }));
    });

    it.each([FolioCategory.PAYMENT, FolioCategory.DEPOSIT, FolioCategory.REFUND])(
      'refuses to delete %s lines',
      async (category) => {
        folioRepo.findOne.mockResolvedValue(mockFolioItem({ category }));
        await expect(service.deleteFolioItem('item-1', 'prop-1', OWNER)).rejects.toThrow(ForbiddenException);
        expect(folioRepo.remove).not.toHaveBeenCalled();
      },
    );

    it('throws NotFoundException when item not found', async () => {
      folioRepo.findOne.mockResolvedValue(null);
      await expect(service.deleteFolioItem('nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('voidFolioItem', () => {
    const paymentLine = () =>
      mockFolioItem({ category: FolioCategory.PAYMENT, is_credit: true, total: 500, payment_id: 'pay-1' });

    it('lets an owner void a payment line, voids the payment and audits', async () => {
      folioRepo.findOne.mockResolvedValue(paymentLine());
      const result = await service.voidFolioItem('item-1', 'prop-1', 'Captured twice', OWNER);

      expect(result.voided_at).toBeInstanceOf(Date);
      expect(result.void_reason).toBe('Captured twice');
      expect(fakeManager.update).toHaveBeenCalledWith(
        Payment,
        { id: 'pay-1', property_id: 'prop-1' },
        expect.objectContaining({ status: PaymentStatus.VOIDED }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'folio.item_voided', userId: 'u-owner', newValues: { reason: 'Captured twice' } }),
      );
    });

    it('lets a manager void', async () => {
      folioRepo.findOne.mockResolvedValue(paymentLine());
      await expect(
        service.voidFolioItem('item-1', 'prop-1', 'Wrong guest', { userId: 'm', role: 'manager' }),
      ).resolves.toBeDefined();
    });

    it('forbids front desk staff', async () => {
      folioRepo.findOne.mockResolvedValue(paymentLine());
      await expect(service.voidFolioItem('item-1', 'prop-1', 'oops', STAFF)).rejects.toThrow(ForbiddenException);
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('rejects double void', async () => {
      folioRepo.findOne.mockResolvedValue({ ...paymentLine(), voided_at: new Date() });
      await expect(service.voidFolioItem('item-1', 'prop-1', 'again', OWNER)).rejects.toThrow(BadRequestException);
    });
  });

  // =========================================================================
  // autoPostRoomCharges
  // =========================================================================

  describe('autoPostRoomCharges', () => {
    it('auto-posts a room charge when none exists', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking());
      folioRepo.findOne.mockResolvedValue(null);
      await service.autoPostRoomCharges('booking-1', 'prop-1');
      expect(folioRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ category: FolioCategory.ROOM_CHARGE, is_credit: false, posted_by: 'system' }),
      );
    });

    it('does not duplicate the room charge', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking());
      folioRepo.findOne.mockResolvedValue(mockFolioItem({ category: FolioCategory.ROOM_CHARGE }));
      await service.autoPostRoomCharges('booking-1', 'prop-1');
      expect(folioRepo.save).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      await expect(service.autoPostRoomCharges('nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // moveBooking
  // =========================================================================

  describe('moveBooking', () => {
    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['setTimeout'] }).setSystemTime(new Date('2026-05-20T08:00:00Z'));
      fakeManager.findOne.mockResolvedValue(mockBooking({ check_in: '2026-06-01', check_out: '2026-06-03' }));
      targetRoom = {
        id: 'room-2',
        name: 'Ocean 2',
        is_active: true,
        room_type_id: 'rt-2',
        room_type_name: 'Suite',
        base_price: '1500',
        max_occupancy: 4,
      };
      currentRoom = { name: 'Room 1', room_type_id: 'rt-1', room_type_name: 'Deluxe' };
      availabilityRows = [
        { date: '2026-06-01', status: 'available' },
        { date: '2026-06-02', status: 'available' },
      ];
      bookingsRepo.findOne.mockResolvedValue(mockBooking({ room: { name: 'Ocean 2' } }));
    });

    it('moves the booking, swaps availability, audits and emits a modified event', async () => {
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER);

      expect(fakeManager.update).toHaveBeenCalledWith(Booking, { id: 'booking-1' }, { room_id: 'room-2' });
      const sqls = fakeManager.query.mock.calls.map((c: any[]) => c[0]);
      expect(sqls.some((q: string) => q.includes("SET status = 'available', booking_id = NULL"))).toBe(true);
      expect(sqls.some((q: string) => q.includes("SET status = 'booked'"))).toBe(true);
      expect(result.nights).toBe(2);
      expect(result.adjustment).toBe(0);
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'booking.room_moved', entityId: 'booking-1' }),
      );
      expect(mockEvents.emit).toHaveBeenCalledWith(BOOKING_EVENTS.MODIFIED, expect.anything());
    });

    it('posts a folio adjustment when repricing to a dearer room type', async () => {
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2', reprice: true }, OWNER);

      expect(result.adjustment).toBe(1000); // (1500 - 1000) * 2 nights
      expect(fakeManager.create).toHaveBeenCalledWith(
        FolioItem,
        expect.objectContaining({ category: FolioCategory.OTHER, total: 1000, is_credit: false }),
      );
    });

    it('posts a credit when the new room type is cheaper', async () => {
      targetRoom.base_price = '800';
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2', reprice: true }, OWNER);
      expect(result.adjustment).toBe(-400);
      expect(fakeManager.create).toHaveBeenCalledWith(
        FolioItem,
        expect.objectContaining({ category: FolioCategory.DISCOUNT, total: 400, is_credit: true }),
      );
    });

    it('reprices with the pricing engine (seasonal rate), not base_price (B18)', async () => {
      mockInventory.getEffectivePrice.mockResolvedValueOnce(2000).mockResolvedValueOnce(1200);
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2', reprice: true }, OWNER);
      expect(result.adjustment).toBe(1200); // (2000 + 1200) - 1000 * 2
      expect(mockInventory.getEffectivePrice).toHaveBeenCalledWith('rt-2', 'prop-1', '2026-06-01');
      expect(mockInventory.getEffectivePrice).toHaveBeenCalledWith('rt-2', 'prop-1', '2026-06-02');
      expect(mockPricing.calculatePrice).toHaveBeenCalledWith('prop-1', 'rt-2', 1200, '2026-06-01', 1, expect.any(Number), 0, 'room-2');
    });

    it('masks the guest id_number in the move response (B4)', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking({ guest: { first_name: 'A', last_name: 'B', id_number: '9001015009087' } } as any));
      const result: any = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER);
      expect(result.booking.guest.id_number).toBe('*********9087');
    });

    it('does not reprice within the same room type', async () => {
      targetRoom.room_type_id = 'rt-1';
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2', reprice: true }, OWNER);
      expect(result.adjustment).toBe(0);
    });

    it('only moves tonight onwards for an in-house guest', async () => {
      jest.setSystemTime(new Date('2026-06-02T08:00:00Z'));
      fakeManager.findOne.mockResolvedValue(
        mockBooking({ status: BookingStatus.CHECKED_IN, check_in: '2026-06-01', check_out: '2026-06-04' }),
      );
      availabilityRows = [
        { date: '2026-06-02', status: 'available' },
        { date: '2026-06-03', status: 'available' },
      ];
      const result = await service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER);
      expect(result.movedFrom).toBe('2026-06-02');
      expect(result.nights).toBe(2);
    });

    it('rejects with 409 when a remaining night is not free', async () => {
      availabilityRows = [
        { date: '2026-06-01', status: 'available' },
        { date: '2026-06-02', status: 'booked' },
      ];
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER)).rejects.toThrow(
        ConflictException,
      );
      expect(fakeManager.update).not.toHaveBeenCalled();
    });

    it('rejects a room that is not in the property', async () => {
      targetRoom = undefined;
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-x' }, OWNER)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('maps the GiST exclusion violation to 409', async () => {
      fakeManager.update.mockRejectedValueOnce({ code: '23P01' });
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER)).rejects.toThrow(
        ConflictException,
      );
    });

    it('tries again after one serialization failure', async () => {
      fakeManager.update.mockRejectedValueOnce({ code: '40001' });
      await expect(
        service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER),
      ).resolves.toMatchObject({ bookingId: 'booking-1' });
    });

    it('answers 409 when the serialization failures continue', async () => {
      for (let i = 0; i < 12; i++) mockDataSource.transaction.mockRejectedValueOnce({ code: '40001' });
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects cancelled bookings, same room and over-capacity rooms', async () => {
      fakeManager.findOne.mockResolvedValueOnce(mockBooking({ status: BookingStatus.CANCELLED }));
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-1' }, OWNER)).rejects.toThrow(
        /already in that room/,
      );
      targetRoom.max_occupancy = 1;
      await expect(service.moveBooking('prop-1', 'booking-1', { roomId: 'room-2' }, OWNER)).rejects.toThrow(
        /sleeps 1/,
      );
    });
  });
});
