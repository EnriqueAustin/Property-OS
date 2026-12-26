import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BookingsCleanupService } from './bookings-cleanup.service';
import { Booking, BookingStatus, BookingSource } from './entities/booking.entity';
import { RoomAvailability } from '../inventory/entities/room-availability.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';

const bookingUpdateQb = {
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({ affected: 1 }),
};

const mockBookingsRepo = {
  find: jest.fn(),
  findOne: jest.fn(),
  save: jest.fn(),
  createQueryBuilder: jest.fn(() => bookingUpdateQb),
  // payments lookups: default = no completed payments
  manager: { query: jest.fn().mockResolvedValue([]) },
};

const mockEmitter = { emit: jest.fn() };

const mockAvailabilityRepo = {
  createQueryBuilder: jest.fn(() => ({
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 2 }),
  })),
};

const expiredBooking = (overrides: any = {}) => ({
  id: 'booking-1',
  property_id: 'prop-1',
  room_id: 'room-1',
  status: BookingStatus.PENDING,
  source: BookingSource.DIRECT,
  booked_at: new Date(Date.now() - 60 * 60 * 1000), // 1 hour ago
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
        { provide: getRepositoryToken(RoomAvailability), useValue: mockAvailabilityRepo },
        { provide: EventEmitter2, useValue: mockEmitter },
      ],
    }).compile();

    service = module.get<BookingsCleanupService>(BookingsCleanupService);
    jest.clearAllMocks();
    mockBookingsRepo.manager.query.mockResolvedValue([]);
  });

  describe('cancelExpiredPendingBookings', () => {
    it('should do nothing when no expired bookings exist', async () => {
      mockBookingsRepo.find.mockResolvedValue([]);

      await service.cancelExpiredPendingBookings();

      expect(mockBookingsRepo.save).not.toHaveBeenCalled();
    });

    it('should cancel expired pending bookings and release availability', async () => {
      const booking = expiredBooking();
      mockBookingsRepo.find.mockResolvedValueOnce([booking]);
      mockBookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      await service.cancelExpiredPendingBookings();

      expect(mockBookingsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'booking-1',
          status: BookingStatus.CANCELLED,
          cancelled_at: expect.any(Date),
          cancellation_reason: expect.stringContaining('Auto-cancelled'),
        }),
      );
      expect(mockAvailabilityRepo.createQueryBuilder).toHaveBeenCalled();
    });

    it('should cancel all siblings in a multi-room group', async () => {
      const booking1 = expiredBooking({ id: 'b-1', group_id: 'grp-1' });
      const booking2 = expiredBooking({ id: 'b-2', group_id: 'grp-1' });
      const sibling = expiredBooking({ id: 'b-3', group_id: 'grp-1' });

      // First call: expired bookings, second call: group siblings
      mockBookingsRepo.find
        .mockResolvedValueOnce([booking1])
        .mockResolvedValueOnce([booking1, booking2, sibling]);
      mockBookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      await service.cancelExpiredPendingBookings();

      // Should cancel all 3 (deduplicated)
      expect(mockBookingsRepo.save).toHaveBeenCalledTimes(3);
    });

    it('should deduplicate bookings that appear in both expired and sibling lists', async () => {
      const booking = expiredBooking({ id: 'b-1', group_id: 'grp-1' });

      mockBookingsRepo.find
        .mockResolvedValueOnce([booking])
        .mockResolvedValueOnce([booking]); // same booking as sibling
      mockBookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      await service.cancelExpiredPendingBookings();

      expect(mockBookingsRepo.save).toHaveBeenCalledTimes(1);
    });

    it('should not fetch group siblings when no group_ids exist', async () => {
      const booking = expiredBooking({ group_id: null });
      mockBookingsRepo.find.mockResolvedValueOnce([booking]);
      mockBookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      await service.cancelExpiredPendingBookings();

      // Only one find call (initial expired query)
      expect(mockBookingsRepo.find).toHaveBeenCalledTimes(1);
      expect(mockBookingsRepo.save).toHaveBeenCalledTimes(1);
    });

    it('never auto-cancels a pending booking that has a completed payment', async () => {
      mockBookingsRepo.find.mockResolvedValueOnce([expiredBooking()]);
      mockBookingsRepo.manager.query.mockResolvedValueOnce([{ booking_id: 'booking-1' }]);

      await service.cancelExpiredPendingBookings();

      expect(mockBookingsRepo.save).not.toHaveBeenCalled();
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

    it('ignores bookings that are not pending', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(expiredBooking({ status: BookingStatus.CONFIRMED }));

      await service.confirmOnPayment(event);

      expect(mockBookingsRepo.manager.query).not.toHaveBeenCalled();
    });
  });
});
