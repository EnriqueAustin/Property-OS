import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BookingsCleanupService } from './bookings-cleanup.service';
import { Booking, BookingStatus, BookingSource } from './entities/booking.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';

const bookingUpdateQb = {
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({ affected: 1 }),
};

const manager = {
  // payments lookups: default = no completed payments
  query: jest.fn().mockResolvedValue([]),
  find: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
  transaction: jest.fn((work: (m: any) => unknown) => work(manager)),
};

const mockBookingsRepo = {
  find: jest.fn(),
  findOne: jest.fn(),
  save: jest.fn(),
  createQueryBuilder: jest.fn(() => bookingUpdateQb),
  manager,
};

const mockEmitter = { emit: jest.fn() };

const expiredBooking = (overrides: any = {}) => ({
  id: 'booking-1',
  property_id: 'prop-1',
  room_id: 'room-1',
  status: BookingStatus.PENDING,
  source: BookingSource.DIRECT,
  booked_at: new Date(Date.now() - 60 * 60 * 1000), // 1 hour ago
  hold_expires_at: null,
  group_id: null,
  ...overrides,
});

describe('BookingsCleanupService', () => {
  let service: BookingsCleanupService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsCleanupService,
        { provide: getRepositoryToken(Booking), useValue: mockBookingsRepo },
        { provide: EventEmitter2, useValue: mockEmitter },
      ],
    }).compile();

    service = module.get<BookingsCleanupService>(BookingsCleanupService);
    jest.clearAllMocks();
    manager.query.mockReset().mockResolvedValue([]);
    manager.find.mockReset();
    manager.findOne.mockReset().mockResolvedValue({ timezone: 'Africa/Johannesburg' });
  });

  describe('cancelExpiredPendingBookings', () => {
    const releasesRooms = () =>
      manager.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE room_availability'));

    it('does nothing when no hold has run out', async () => {
      mockBookingsRepo.find.mockResolvedValue([]);
      await service.cancelExpiredPendingBookings();
      expect(manager.transaction).not.toHaveBeenCalled();
    });

    it('cancels an unpaid booking, frees its room and announces it', async () => {
      const booking = expiredBooking();
      mockBookingsRepo.find.mockResolvedValueOnce([booking]);
      manager.find.mockResolvedValueOnce([booking]);

      await service.cancelExpiredPendingBookings();

      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        ['booking-1'],
        expect.objectContaining({
          status: BookingStatus.CANCELLED,
          cancellation_reason: 'Auto-cancelled: no payment received within 30 minutes',
        }),
      );
      expect(releasesRooms()).toBe(true);
      expect(mockEmitter.emit).toHaveBeenCalledWith(
        'booking.cancelled',
        expect.objectContaining({ bookingId: 'booking-1', propertyId: 'prop-1' }),
      );
    });

    it('gives the real deadline as the reason when the hold was longer', async () => {
      const booking = expiredBooking({ hold_expires_at: new Date('2026-06-03T12:00:00Z') });
      mockBookingsRepo.find.mockResolvedValueOnce([booking]);
      manager.find.mockResolvedValueOnce([booking]);

      await service.cancelExpiredPendingBookings();

      const reason = manager.update.mock.calls[0][2].cancellation_reason as string;
      expect(reason).toMatch(/^Auto-cancelled: no payment received by .*2026.*14:00/);
    });

    it('cancels a multi-room group once, as a whole', async () => {
      const group = ['b-1', 'b-2', 'b-3'].map((id) => expiredBooking({ id, group_id: 'grp-1' }));
      mockBookingsRepo.find.mockResolvedValueOnce(group.slice(0, 2));
      manager.find.mockResolvedValueOnce(group);

      await service.cancelExpiredPendingBookings();

      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.update.mock.calls[0][1]).toEqual(['b-1', 'b-2', 'b-3']);
    });

    it.each([
      ['paid and confirmed', { status: BookingStatus.CONFIRMED }],
      ['given a longer hold', { hold_expires_at: new Date(Date.now() + 60_000) }],
    ])('leaves a booking that was %s after the scan', async (_, change) => {
      mockBookingsRepo.find.mockResolvedValueOnce([expiredBooking()]);
      manager.find.mockResolvedValueOnce([expiredBooking(change)]);
      await service.cancelExpiredPendingBookings();
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('never cancels a booking that has a completed payment', async () => {
      mockBookingsRepo.find.mockResolvedValueOnce([expiredBooking()]);
      manager.find.mockResolvedValueOnce([expiredBooking()]);
      manager.query.mockResolvedValueOnce([{ '?column?': 1 }]);

      await service.cancelExpiredPendingBookings();

      expect(manager.update).not.toHaveBeenCalled();
      expect(mockEmitter.emit).not.toHaveBeenCalled();
    });

    it('carries on with the next booking when one fails', async () => {
      mockBookingsRepo.find.mockResolvedValueOnce([
        expiredBooking({ id: 'bad' }),
        expiredBooking({ id: 'good' }),
      ]);
      manager.find
        .mockRejectedValueOnce(new Error('deadlock'))
        .mockResolvedValueOnce([expiredBooking({ id: 'good' })]);
      await service.cancelExpiredPendingBookings();
      expect(manager.update.mock.calls[0][1]).toEqual(['good']);
    });
  });

  describe('confirmOnPayment', () => {
    const event = { bookingId: 'booking-1', amount: 500, method: 'PayFast' } as any;

    it('confirms a pending booking once completed payments cover the deposit', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(expiredBooking({ deposit_amount: 500 }));
      mockBookingsRepo.manager.query.mockResolvedValueOnce([{ paid_cents: '50000' }]);

      await service.confirmOnPayment(event);

      expect(bookingUpdateQb.set).toHaveBeenCalledWith({ status: BookingStatus.CONFIRMED });
      expect(mockEmitter.emit).toHaveBeenCalledWith(
        'booking.modified',
        expect.objectContaining({ bookingId: 'booking-1', propertyId: 'prop-1' }),
      );
    });

    it('keeps the booking pending while the deposit is only partly paid', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(expiredBooking({ deposit_amount: 500 }));
      mockBookingsRepo.manager.query.mockResolvedValueOnce([{ paid_cents: '20000' }]);

      await service.confirmOnPayment(event);

      expect(bookingUpdateQb.set).not.toHaveBeenCalled();
      expect(mockEmitter.emit).not.toHaveBeenCalled();
    });

    it('confirms every pending room of a group when the group deposit is covered', async () => {
      const a = expiredBooking({ id: 'a', group_id: 'g', deposit_amount: 300 });
      const b = expiredBooking({ id: 'b', group_id: 'g', deposit_amount: 200 });
      mockBookingsRepo.findOne.mockResolvedValue(a);
      mockBookingsRepo.find.mockResolvedValueOnce([a, b]);
      mockBookingsRepo.manager.query.mockResolvedValueOnce([{ paid_cents: '50000' }]);

      await service.confirmOnPayment({ ...event, bookingId: 'a' });

      expect(bookingUpdateQb.execute).toHaveBeenCalledTimes(2);
      expect(mockEmitter.emit).toHaveBeenCalledTimes(2);
    });

    it('reports a payment whose room was sold after the hold ran out', async () => {
      const lapsed = {
        status: BookingStatus.CANCELLED,
        cancellation_reason: 'Auto-cancelled: no payment received within 30 minutes',
      };
      mockBookingsRepo.findOne.mockResolvedValue(expiredBooking({ ...lapsed, reference_number: 'R1' }));
      manager.query
        .mockResolvedValueOnce([
          { id: 'booking-1', room_id: 'room-1', room_name: 'One', check_in: '2099-01-01', check_out: '2099-01-02', ...lapsed },
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ status: 'booked' }]);

      await service.confirmOnPayment(event);

      expect(bookingUpdateQb.set).not.toHaveBeenCalled();
      expect(mockEmitter.emit).toHaveBeenCalledTimes(1);
      expect(mockEmitter.emit).toHaveBeenCalledWith(
        'payment.unplaced',
        expect.objectContaining({ bookingId: 'booking-1', referenceNumber: 'R1', amount: 500 }),
      );
    });

    it('ignores bookings that are not pending', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(expiredBooking({ status: BookingStatus.CONFIRMED }));

      await service.confirmOnPayment(event);

      expect(mockBookingsRepo.manager.query).not.toHaveBeenCalled();
    });
  });
});
