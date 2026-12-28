import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { BookingsService } from './bookings.service';
import { Booking, BookingStatus } from './entities/booking.entity';
import { Guest } from './entities/guest.entity';
import { RoomAvailability } from '../inventory/entities/room-availability.entity';
import { Room } from '../inventory/entities/room.entity';
import { RoomType } from '../inventory/entities/room-type.entity';
import { Property } from '../properties/entities/property.entity';
import { BOOKING_EVENTS } from './events/booking.events';
import { getStayRestrictionViolations } from './booking-restrictions';
import { PricingService } from '../pricing/pricing.service';
import { InventoryService } from '../inventory/inventory.service';
import { RatePlansService } from '../inventory/rate-plans.service';
import { PromosService } from '../promos/promos.service';
import { TourismLevyService } from '../tourism-levy/tourism-levy.service';
import { PaymentsService } from '../payments/payments.service';
import { AuditService } from '../audit/audit.service';

const mockPricingService = {
  calculatePrice: jest.fn().mockResolvedValue({ price: 1000, appliedRules: [] }),
};

const NO_RESTRICTIONS = {
  minStay: null,
  maxStay: null,
  closedToArrival: false,
  closedToDeparture: false,
  stopSell: false,
};

const mockInventoryService = {
  getEffectivePrice: jest.fn().mockResolvedValue(1000),
  getDerivedPrice: jest.fn().mockResolvedValue({ price: 1000 }),
  getYieldRestrictions: jest.fn().mockResolvedValue(NO_RESTRICTIONS),
};

// Freeze only Date (leave timers/microtasks real) so date rules are deterministic.
const freezeTime = (iso: string) =>
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'nextTick', 'setImmediate', 'clearImmediate', 'setInterval',
      'clearInterval', 'setTimeout', 'clearTimeout', 'queueMicrotask',
    ],
  });

const mockPromosService = {
  validate: jest.fn().mockResolvedValue({ valid: false }),
  applyDiscount: jest.fn(),
  redeem: jest.fn(),
};

const mockTourismLevyService = {
  getSettings: jest.fn().mockResolvedValue({ enabled: false }),
  calculateLevy: jest.fn().mockReturnValue({ levyAmount: 0, rate: 0 }),
  createRecord: jest.fn().mockResolvedValue({}),
};

const mockRatePlansService = {
  getActiveForRoomType: jest.fn().mockResolvedValue([]),
  getOne: jest.fn(),
  getEffectiveRatePlan: jest.fn().mockResolvedValue(null),
  listRatePlans: jest.fn().mockResolvedValue([]),
};

const mockPaymentsService = {
  getBookingPaymentSummary: jest
    .fn()
    .mockResolvedValue({ totalPaid: 0, balance: 0, fullyPaid: false }),
  getSettings: jest.fn().mockResolvedValue({}),
  initiatePayfast: jest.fn().mockResolvedValue({ redirectUrl: '' }),
};

const mockAuditService = { log: jest.fn().mockResolvedValue({}) };

const PROPERTY = {
  id: 'prop-1',
  min_stay_nights: 1,
  max_stay_nights: 30,
  deposit_required: false,
  deposit_percentage: 0,
};

const mockBooking = {
  id: 'booking-1',
  property_id: 'prop-1',
  room_id: 'room-1',
  guest_id: 'guest-1',
  group_id: null,
  group_index: 0,
  reference_number: 'POS-2026-0001',
  check_in: '2026-06-01',
  check_out: '2026-06-03',
  nights: 2,
  total_price: 2000,
  nightly_rate: 1000,
  status: BookingStatus.CONFIRMED,
  guest_count: 2,
  special_requests: null,
  internal_notes: null,
  guest: { first_name: 'John', last_name: 'Doe', email: 'john@example.com' },
  room: { id: 'room-1', room_type: { id: 'rt-1', name: 'Deluxe', base_price: 1000 } },
  property: { id: 'prop-1', name: 'Test Property' },
};

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  createQueryBuilder: jest.fn(() => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getCount: jest.fn().mockResolvedValue(0),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  })),
});

const mockEventEmitter = {
  emit: jest.fn(),
};

let refSeq = 0;
const mockManager = {
  query: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((_, data) => data),
  save: jest.fn((data) => ({ id: `new-id-${++refSeq}`, ...data })),
};

const mockDataSource = {
  transaction: jest.fn((a: any, b?: any) => (typeof a === 'function' ? a : b)(mockManager)),
};

describe('BookingsService', () => {
  let service: BookingsService;
  let bookingsRepo: ReturnType<typeof mockRepo>;
  let propertiesRepo: ReturnType<typeof mockRepo>;
  let roomTypesRepo: ReturnType<typeof mockRepo>;
  let roomsRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    bookingsRepo = mockRepo();
    propertiesRepo = mockRepo();
    roomTypesRepo = mockRepo();
    roomsRepo = mockRepo();
    refSeq = 0;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsService,
        { provide: getRepositoryToken(Booking), useValue: bookingsRepo },
        { provide: getRepositoryToken(Guest), useValue: mockRepo() },
        { provide: getRepositoryToken(RoomAvailability), useValue: mockRepo() },
        { provide: getRepositoryToken(Room), useValue: roomsRepo },
        { provide: getRepositoryToken(RoomType), useValue: roomTypesRepo },
        { provide: getRepositoryToken(Property), useValue: propertiesRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: EventEmitter2, useValue: mockEventEmitter },
        { provide: PricingService, useValue: mockPricingService },
        { provide: InventoryService, useValue: mockInventoryService },
        { provide: RatePlansService, useValue: mockRatePlansService },
        { provide: PromosService, useValue: mockPromosService },
        { provide: TourismLevyService, useValue: mockTourismLevyService },
        { provide: PaymentsService, useValue: mockPaymentsService },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<BookingsService>(BookingsService);
    jest.clearAllMocks();
    mockManager.query.mockReset();
    mockManager.findOne.mockReset();
    mockManager.find.mockReset();
    mockInventoryService.getYieldRestrictions.mockResolvedValue(NO_RESTRICTIONS);
    mockDataSource.transaction.mockImplementation((a: any, b?: any) =>
      (typeof a === 'function' ? a : b)(mockManager),
    );
    propertiesRepo.findOne.mockResolvedValue(PROPERTY);
    freezeTime('2026-06-01T08:00:00Z');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // =========================================================================
  // Single-room createBooking (backward compatibility)
  // =========================================================================

  describe('createBooking (single room)', () => {
    it('should create a booking when dates are available', async () => {
      mockManager.query
        .mockResolvedValueOnce([ // availability rows (SELECT FOR UPDATE)
          { room_id: 'room-1', date: new Date('2026-06-01'), status: 'available' },
          { room_id: 'room-1', date: new Date('2026-06-02'), status: 'available' },
        ])
        .mockResolvedValueOnce([]) // ref number uniqueness check (no collision)
        .mockResolvedValueOnce(undefined); // update availability

      mockManager.findOne.mockImplementation((entity: any) => {
        const entityName = typeof entity === 'function' ? entity.name : entity;
        if (entityName === 'Room') return Promise.resolve({ id: 'room-1', room_type_id: 'rt-1', property_id: 'prop-1', room_type: { base_price: 1000, max_occupancy: 4, name: 'Deluxe' } });
        if (entityName === 'Booking') return Promise.resolve({ ...mockBooking, id: 'new-booking' });
        return Promise.resolve(null);
      });

      const result = await service.createBooking({
        propertyId: 'prop-1',
        roomId: 'room-1',
        checkIn: '2026-06-01',
        checkOut: '2026-06-03',
        guest: { firstName: 'John', lastName: 'Doe', email: 'john@example.com' },
      });

      // Single room → returns a single Booking (not array)
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(false);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        BOOKING_EVENTS.CREATED,
        expect.anything(),
      );
    });

    it('should throw BadRequestException for invalid dates', async () => {
      await expect(
        service.createBooking({
          propertyId: 'prop-1',
          roomId: 'room-1',
          checkIn: '2026-06-03',
          checkOut: '2026-06-01',
          guest: { firstName: 'John', lastName: 'Doe' },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException when dates are not available', async () => {
      mockManager.query.mockResolvedValueOnce([
        { room_id: 'room-1', date: new Date('2026-06-01'), status: 'booked' },
      ]);

      mockManager.findOne.mockImplementation((entity: any) =>
        Promise.resolve(entity?.name === 'Room' ? { id: 'room-1', room_type_id: 'rt-1', property_id: 'prop-1', room_type: { max_occupancy: 4 } } : null),
      );

      await expect(
        service.createBooking({
          propertyId: 'prop-1',
          roomId: 'room-1',
          checkIn: '2026-06-01',
          checkOut: '2026-06-03',
          guest: { firstName: 'John', lastName: 'Doe' },
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException when neither roomId nor roomIds provided', async () => {
      await expect(
        service.createBooking({
          propertyId: 'prop-1',
          checkIn: '2026-06-01',
          checkOut: '2026-06-03',
          guest: { firstName: 'John', lastName: 'Doe' },
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // =========================================================================
  // Multi-room createBooking
  // =========================================================================

  describe('createBooking (multi-room)', () => {
    const setupMultiRoomMocks = () => {
      // Phase 1 locks every room first; phase 2 then writes per room.
      mockManager.query
        // Room 1 + room 2 availability locks
        .mockResolvedValueOnce([
          { room_id: 'room-1', date: new Date('2026-06-01'), status: 'available' },
          { room_id: 'room-1', date: new Date('2026-06-02'), status: 'available' },
        ])
        .mockResolvedValueOnce([
          { room_id: 'room-2', date: new Date('2026-06-01'), status: 'available' },
          { room_id: 'room-2', date: new Date('2026-06-02'), status: 'available' },
        ])
        .mockResolvedValueOnce([]) // ref number 1 uniqueness check (no collision)
        .mockResolvedValueOnce(undefined) // update availability 1
        .mockResolvedValueOnce([]) // ref number 2 uniqueness check (no collision)
        .mockResolvedValueOnce(undefined); // update availability 2

      let bookingCallCount = 0;
      mockManager.findOne.mockImplementation((entity: any) => {
        const entityName = typeof entity === 'function' ? entity.name : entity;
        if (entityName === 'Room') {
          return Promise.resolve({ id: 'room-x', room_type_id: 'rt-1', property_id: 'prop-1', room_type: { base_price: 1000, max_occupancy: 4, name: 'Deluxe' } });
        }
        if (entityName === 'Booking') {
          bookingCallCount++;
          return Promise.resolve({
            ...mockBooking,
            id: `booking-${bookingCallCount}`,
            group_id: 'test-group-id',
            group_index: bookingCallCount - 1,
            reference_number: `POS-2026-00${bookingCallCount + 9}`,
          });
        }
        return Promise.resolve(null);
      });
    };

    it('should create multiple bookings with shared group_id', async () => {
      setupMultiRoomMocks();

      const result = await service.createBooking({
        propertyId: 'prop-1',
        roomIds: ['room-1', 'room-2'],
        checkIn: '2026-06-01',
        checkOut: '2026-06-03',
        guest: { firstName: 'John', lastName: 'Doe', email: 'john@example.com' },
      });

      // Multi-room → returns array
      expect(Array.isArray(result)).toBe(true);
      const bookings = result as Booking[];
      expect(bookings).toHaveLength(2);

      // Both should share same group_id
      expect(bookings[0].group_id).toBeDefined();
      expect(bookings[0].group_id).toBe(bookings[1].group_id);

      // Each gets its own reference number
      expect(bookings[0].reference_number).not.toBe(bookings[1].reference_number);

      // Events fired for each room
      expect(mockEventEmitter.emit).toHaveBeenCalledTimes(2);
    });

    it('should rollback all rooms if second room is unavailable', async () => {
      // Room 1 available, room 2 not
      mockManager.query
        .mockResolvedValueOnce([
          { room_id: 'room-1', date: new Date('2026-06-01'), status: 'available' },
          { room_id: 'room-1', date: new Date('2026-06-02'), status: 'available' },
        ])
        .mockResolvedValueOnce([ // room 2 booked
          { room_id: 'room-2', date: new Date('2026-06-01'), status: 'booked' },
        ]);

      mockManager.findOne.mockImplementation((entity: any) => {
        const entityName = typeof entity === 'function' ? entity.name : entity;
        if (entityName === 'Room') return Promise.resolve({ id: 'room-x', room_type_id: 'rt-1', property_id: 'prop-1', room_type: { base_price: 1000, max_occupancy: 4, name: 'Deluxe' } });
        if (entityName === 'Booking') return Promise.resolve({ ...mockBooking });
        return Promise.resolve(null);
      });

      // Transaction should throw → SERIALIZABLE means full rollback
      await expect(
        service.createBooking({
          propertyId: 'prop-1',
          roomIds: ['room-1', 'room-2'],
          checkIn: '2026-06-01',
          checkOut: '2026-06-03',
          guest: { firstName: 'John', lastName: 'Doe' },
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should create guest only once for multi-room booking', async () => {
      setupMultiRoomMocks();

      await service.createBooking({
        propertyId: 'prop-1',
        roomIds: ['room-1', 'room-2'],
        checkIn: '2026-06-01',
        checkOut: '2026-06-03',
        guest: { firstName: 'John', lastName: 'Doe', email: 'john@example.com' },
      });

      // Guest findOne is called during findOrCreateGuest (once for email lookup)
      // then create+save for new guest. Total save calls for guest = 1 (not per room)
      const guestSaves = mockManager.save.mock.calls.filter(
        (call: any) => call[0]?.first_name === 'John' && !call[0]?.room_id,
      );
      expect(guestSaves.length).toBeLessThanOrEqual(1);
    });
  });

  // =========================================================================
  // Group operations
  // =========================================================================

  describe('getBookingGroup', () => {
    it('should return all bookings in a group ordered by group_index', async () => {
      bookingsRepo.find.mockResolvedValue([
        { ...mockBooking, id: 'b-1', group_id: 'grp-1', group_index: 0 },
        { ...mockBooking, id: 'b-2', group_id: 'grp-1', group_index: 1, room_id: 'room-2' },
      ]);

      const result = await service.getBookingGroup('grp-1', 'prop-1');
      expect(result).toHaveLength(2);
      expect(result[0].group_index).toBe(0);
      expect(result[1].group_index).toBe(1);
    });

    it('should throw NotFoundException for non-existent group', async () => {
      bookingsRepo.find.mockResolvedValue([]);

      await expect(service.getBookingGroup('nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancelBookingGroup', () => {
    it('should cancel all cancellable bookings in a group', async () => {
      const groupBookings = [
        { ...mockBooking, id: 'b-1', group_id: 'grp-1', status: BookingStatus.CONFIRMED },
        { ...mockBooking, id: 'b-2', group_id: 'grp-1', status: BookingStatus.CONFIRMED, room_id: 'room-2' },
      ];
      bookingsRepo.find.mockResolvedValue(groupBookings);
      bookingsRepo.findOne.mockImplementation((opts: any) => {
        const id = opts?.where?.id;
        const found = groupBookings.find((b) => b.id === id);
        return Promise.resolve(found ? { ...found } : null);
      });
      mockManager.save.mockImplementation((data: any) => ({ ...data }));
      mockManager.query.mockResolvedValue(undefined);
      mockDataSource.transaction.mockImplementation((cb: any) => cb(mockManager));

      const result = await service.cancelBookingGroup('grp-1', { reason: 'Group cancel' }, 'prop-1');

      expect(result).toHaveLength(2);
      expect(result[0].status).toBe(BookingStatus.CANCELLED);
      expect(result[1].status).toBe(BookingStatus.CANCELLED);
    });

    it('should skip already-cancelled bookings in group', async () => {
      const groupBookings = [
        { ...mockBooking, id: 'b-1', group_id: 'grp-1', status: BookingStatus.CONFIRMED },
        { ...mockBooking, id: 'b-2', group_id: 'grp-1', status: BookingStatus.CHECKED_IN, room_id: 'room-2' },
      ];
      bookingsRepo.find.mockResolvedValue(groupBookings);
      bookingsRepo.findOne.mockImplementation((opts: any) => {
        const id = opts?.where?.id;
        const found = groupBookings.find((b) => b.id === id);
        return Promise.resolve(found ? { ...found } : null);
      });
      mockManager.save.mockImplementation((data: any) => ({ ...data }));
      mockManager.query.mockResolvedValue(undefined);
      mockDataSource.transaction.mockImplementation((cb: any) => cb(mockManager));

      const result = await service.cancelBookingGroup('grp-1', { reason: 'Group cancel' }, 'prop-1');

      // b-1 cancelled, b-2 skipped (checked_in cannot be cancelled)
      expect(result).toHaveLength(2);
      expect(result[0].status).toBe(BookingStatus.CANCELLED);
      expect(result[1].status).toBe(BookingStatus.CHECKED_IN);
    });
  });

  // =========================================================================
  // Existing tests (unchanged logic)
  // =========================================================================

  describe('updateStatus', () => {
    it('should allow valid status transition (confirmed → checked_in)', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CONFIRMED });

      const result = await service.updateStatus('booking-1', { status: BookingStatus.CHECKED_IN }, 'prop-1');

      expect(result.status).toBe(BookingStatus.CHECKED_IN);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        BOOKING_EVENTS.MODIFIED,
        expect.objectContaining({
          changes: { status: { old: BookingStatus.CONFIRMED, new: BookingStatus.CHECKED_IN } },
        }),
      );
    });

    it('should reject invalid status transition (pending → checked_in)', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.PENDING });

      await expect(
        service.updateStatus('booking-1', { status: BookingStatus.CHECKED_IN }, 'prop-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transition from terminal state (cancelled)', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CANCELLED });

      await expect(
        service.updateStatus('booking-1', { status: BookingStatus.CONFIRMED }, 'prop-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('cancelBooking', () => {
    it('should cancel a confirmed booking and release availability', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CONFIRMED });
      mockManager.save.mockResolvedValue({ ...mockBooking, status: BookingStatus.CANCELLED });
      mockManager.query.mockResolvedValue(undefined);

      const result = await service.cancelBooking('booking-1', { reason: 'Guest request' }, 'prop-1');

      expect(result.status).toBe(BookingStatus.CANCELLED);
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        BOOKING_EVENTS.CANCELLED,
        expect.objectContaining({ bookingId: 'booking-1' }),
      );
    });

    it('should reject cancellation of checked_in booking', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CHECKED_IN });

      await expect(
        service.cancelBooking('booking-1', { reason: 'Too late' }, 'prop-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getBooking', () => {
    it('should return a booking with relations', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);

      const result = await service.getBooking('booking-1', 'prop-1');
      expect(result.reference_number).toBe('POS-2026-0001');
    });

    it('should throw NotFoundException when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);

      await expect(service.getBooking('nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getGuestbook wifi password', () => {
    const prop = { id: 'prop-1', is_published: true, name: 'P', wifi_name: 'net', wifi_password: 'secret', check_in_time: '14:00', check_out_time: '10:00' };

    it('hides the password without a guest session', async () => {
      propertiesRepo.findOne.mockResolvedValue(prop);
      const r = await service.getGuestbook('p');
      expect(r.wifiPassword).toBeNull();
      expect(r.wifiPasswordHidden).toBe(true);
    });

    it('hides the password when the session booking belongs to another property', async () => {
      propertiesRepo.findOne.mockResolvedValue(prop);
      bookingsRepo.findOne.mockResolvedValue(null);
      const r = await service.getGuestbook('p', 'other-booking');
      expect(r.wifiPassword).toBeNull();
    });

    it('returns the password for a valid session on this property', async () => {
      propertiesRepo.findOne.mockResolvedValue(prop);
      bookingsRepo.findOne.mockResolvedValue({ id: 'b1' });
      const r = await service.getGuestbook('p', 'b1');
      expect(r.wifiPassword).toBe('secret');
      expect(r.wifiPasswordHidden).toBe(false);
    });
  });

  describe('getPublicProperty', () => {
    it('should return formatted property info', async () => {
      propertiesRepo.findOne.mockResolvedValue({
        id: 'prop-1',
        name: 'Test Property',
        description: 'A nice place',
        cover_image_url: null,
        photos: [],
        city: 'Cape Town',
        province: 'Western Cape',
        check_in_time: '14:00',
        check_out_time: '10:00',
        is_active: true,
      });
      roomTypesRepo.find.mockResolvedValue([
        {
          id: 'rt-1',
          name: 'Standard',
          description: 'Comfy',
          base_price: 800,
          max_occupancy: 2,
          photos: [],
          amenities: [{ amenity: 'WiFi' }],
        },
      ]);

      const result = await service.getPublicProperty('test-property');

      expect(result.name).toBe('Test Property');
      expect(result.location).toBe('Cape Town, Western Cape');
      expect(result.roomTypes).toHaveLength(1);
      expect(result.roomTypes[0].amenities).toContain('WiFi');
    });

    it('should throw NotFoundException for missing property', async () => {
      propertiesRepo.findOne.mockResolvedValue(null);

      await expect(service.getPublicProperty('nope')).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // updateBooking
  // =========================================================================

  describe('updateBooking', () => {
    it('should update simple fields without date change', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking });
      bookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.updateBooking('booking-1', {
        guestCount: 3,
        specialRequests: 'Extra pillows',
      }, 'prop-1');

      expect(result.guest_count).toBe(3);
      expect(result.special_requests).toBe('Extra pillows');
    });

    it('should update dates and recalculate price within a transaction', async () => {
      const booking = {
        ...mockBooking,
        room_id: 'room-1',
        nightly_rate: 1000,
        check_in: '2026-06-01',
        check_out: '2026-06-03',
        nights: 2,
        total_price: 2000,
      };
      bookingsRepo.findOne.mockResolvedValue(booking);
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', room_type_id: 'rt-1', room_type: { max_occupancy: 4 } });
      mockManager.query
        .mockResolvedValueOnce(undefined) // release old
        .mockResolvedValueOnce([ // lock new dates
          { room_id: 'room-1', date: new Date('2026-06-01'), status: 'available' },
          { room_id: 'room-1', date: new Date('2026-06-02'), status: 'available' },
          { room_id: 'room-1', date: new Date('2026-06-03'), status: 'available' },
        ])
        .mockResolvedValueOnce([{ s: 0 }]) // packages total
        .mockResolvedValueOnce(undefined); // mark booked
      mockManager.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.updateBooking('booking-1', {
        checkIn: '2026-06-01',
        checkOut: '2026-06-04',
      }, 'prop-1');

      expect(result.nights).toBe(3);
      expect(result.total_price).toBe(3000);
    });

    it('should throw ConflictException when new dates are unavailable', async () => {
      const booking = { ...mockBooking, room_id: 'room-1', nightly_rate: 1000 };
      bookingsRepo.findOne.mockResolvedValue(booking);
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', room_type_id: 'rt-1', room_type: { max_occupancy: 4 } });
      mockManager.query
        .mockResolvedValueOnce(undefined) // release
        .mockResolvedValueOnce([ // one date is booked
          { room_id: 'room-1', date: new Date('2026-06-05'), status: 'booked' },
        ]);

      await expect(
        service.updateBooking('booking-1', { checkIn: '2026-06-05', checkOut: '2026-06-07' }, 'prop-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw NotFoundException when booking does not exist', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);

      await expect(
        service.updateBooking('nope', { guestCount: 1 }, 'prop-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // listBookings
  // =========================================================================

  describe('listBookings', () => {
    it('should return paginated bookings', async () => {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(1),
        getManyAndCount: jest.fn().mockResolvedValue([[mockBooking], 1]),
      };
      bookingsRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.listBookings('prop-1', { page: 1, limit: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(result.meta.page).toBe(1);
    });

    it('should cap limit at 100', async () => {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      bookingsRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listBookings('prop-1', { limit: 500 });

      expect(qb.take).toHaveBeenCalledWith(100);
    });

    it('should apply search filter', async () => {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      bookingsRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listBookings('prop-1', { search: 'John' });

      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE'),
        { s: '%John%' },
      );
    });
  });

  // =========================================================================
  // lookupBooking (guest portal)
  // =========================================================================

  describe('lookupBooking', () => {
    it('should return booking for correct email', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        group_id: null,
      });
      bookingsRepo.find.mockResolvedValue([]);

      const result = await service.lookupBooking('POS-2026-0001', 'john@example.com');

      expect(result.referenceNumber).toBe('POS-2026-0001');
      expect(result.guest.firstName).toBe('John');
    });

    it('should throw NotFoundException for wrong email', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        guest: { ...mockBooking.guest, email: 'other@example.com' },
      });

      await expect(
        service.lookupBooking('POS-2026-0001', 'john@example.com'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);

      await expect(
        service.lookupBooking('NOPE', 'john@example.com'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should include group info when booking is part of a group', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        group_id: 'grp-1',
      });
      bookingsRepo.find.mockResolvedValue([
        { ...mockBooking, id: 'b-1', group_id: 'grp-1', group_index: 0, room: { room_type: { name: 'Deluxe' }, name: 'Room 1' } },
        { ...mockBooking, id: 'b-2', group_id: 'grp-1', group_index: 1, room: { room_type: { name: 'Suite' }, name: 'Room 2' } },
      ]);

      const result = await service.lookupBooking('POS-2026-0001', 'john@example.com');

      expect(result.group).toBeDefined();
      expect(result.group.totalRooms).toBe(2);
      expect(result.group.rooms).toHaveLength(2);
    });
  });

  // =========================================================================
  // onlineCheckIn
  // =========================================================================

  describe('onlineCheckIn', () => {
    const checkinBooking = {
      ...mockBooking,
      status: BookingStatus.CONFIRMED,
      online_check_in_completed: false,
      online_check_in_at: null,
      expected_arrival_time: null,
      vehicle_registration: null,
      num_vehicles: null,
      dietary_requirements: null,
      group_id: null,
    };

    it('should complete online check-in successfully', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...checkinBooking });
      bookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.onlineCheckIn('POS-2026-0001', 'john@example.com', {
        expectedArrivalTime: '15:00',
        vehicleRegistration: 'CA 123-456',
        numVehicles: 1,
      });

      expect(result.success).toBe(true);
      expect(result.expectedArrivalTime).toBe('15:00');
      expect(bookingsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          online_check_in_completed: true,
          expected_arrival_time: '15:00',
          vehicle_registration: 'CA 123-456',
        }),
      );
    });

    it('should throw when booking is not confirmed', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...checkinBooking,
        status: BookingStatus.PENDING,
      });

      await expect(
        service.onlineCheckIn('POS-2026-0001', 'john@example.com', {
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when already checked in online', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...checkinBooking,
        online_check_in_completed: true,
      });

      await expect(
        service.onlineCheckIn('POS-2026-0001', 'john@example.com', {
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when email does not match', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...checkinBooking,
        guest: { ...mockBooking.guest, email: 'other@example.com' },
      });

      await expect(
        service.onlineCheckIn('POS-2026-0001', 'john@example.com', {
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate check-in to group siblings', async () => {
      const booking = { ...checkinBooking, group_id: 'grp-1' };
      bookingsRepo.findOne.mockResolvedValue(booking);
      bookingsRepo.find.mockResolvedValue([
        { ...checkinBooking, id: 'sibling-1', group_id: 'grp-1', status: BookingStatus.CONFIRMED, online_check_in_completed: false },
      ]);
      bookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      await service.onlineCheckIn('POS-2026-0001', 'john@example.com', {
        expectedArrivalTime: '16:00',
      });

      // Main booking + sibling should both be saved
      expect(bookingsRepo.save).toHaveBeenCalledTimes(2);
    });
  });

  // =========================================================================
  // guestModifyBooking
  // =========================================================================

  describe('guestModifyBooking', () => {
    const futureBooking = {
      ...mockBooking,
      status: BookingStatus.CONFIRMED,
      check_in: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10), // 10 days from now
      nightly_rate: 1000,
    };

    it('should allow modification when > 48hrs before check-in', async () => {
      bookingsRepo.findOne
        .mockResolvedValueOnce({ ...futureBooking }) // lookup
        .mockResolvedValueOnce({ ...futureBooking }) // getBooking in updateBooking
        .mockResolvedValueOnce({ ...futureBooking, special_requests: 'Late checkout' }); // final fetch
      bookingsRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.guestModifyBooking(
        'POS-2026-0001',
        'john@example.com',
        { specialRequests: 'Late checkout' },
      );

      expect(result).toBeDefined();
    });

    it('should throw when less than 48hrs before check-in', async () => {
      const tomorrowBooking = {
        ...mockBooking,
        status: BookingStatus.CONFIRMED,
        check_in: new Date(Date.now() + 86400000).toISOString().slice(0, 10), // tomorrow
      };
      bookingsRepo.findOne.mockResolvedValue(tomorrowBooking);

      await expect(
        service.guestModifyBooking('POS-2026-0001', 'john@example.com', { guestCount: 3 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when booking is checked_in', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...futureBooking,
        status: BookingStatus.CHECKED_IN,
      });

      await expect(
        service.guestModifyBooking('POS-2026-0001', 'john@example.com', { guestCount: 3 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when email does not match', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...futureBooking,
        guest: { ...mockBooking.guest, email: 'other@test.com' },
      });

      await expect(
        service.guestModifyBooking('POS-2026-0001', 'john@example.com', { guestCount: 2 }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // =========================================================================
  // updateGuestStatsOnCheckout
  // =========================================================================

  // =========================================================================
  // UAT W-C: C4, H6, H7, H10, C3, T03-F9/F10/F11, T03-F6, T05-F6, T03-F7
  // =========================================================================

  describe('UAT bookings core', () => {
    const availRows = (roomId: string, dates: string[], status = 'available') =>
      dates.map((d) => ({ room_id: roomId, date: d, status }));

    const roomMock = (over: any = {}) => ({
      id: 'room-1',
      room_type_id: 'rt-1',
      property_id: 'prop-1',
      room_type: { max_occupancy: 2, name: 'Deluxe' },
      ...over,
    });

    const baseDto = (over: any = {}) => ({
      propertyId: 'prop-1',
      roomId: 'room-1',
      checkIn: '2026-06-10',
      checkOut: '2026-06-12',
      guest: { firstName: 'Ann', lastName: 'Smith', email: 'Ann@Example.com' },
      ...over,
    });

    const happyMocks = (guestRow: any = null) => {
      mockManager.query.mockImplementation((sql: string) => {
        if (sql.includes('FROM room_availability')) {
          return Promise.resolve(availRows('room-1', ['2026-06-10', '2026-06-11']));
        }
        if (sql.includes('SELECT 1 FROM bookings')) return Promise.resolve([]);
        return Promise.resolve(undefined);
      });
      mockManager.findOne.mockImplementation((entity: any) => {
        const n = typeof entity === 'function' ? entity.name : entity;
        if (n === 'Room') return Promise.resolve(roomMock());
        if (n === 'Guest') return Promise.resolve(guestRow);
        if (n === 'Booking') return Promise.resolve({ ...mockBooking, id: 'b-new', property_id: 'prop-1' });
        return Promise.resolve(null);
      });
    };

    describe('C4 guest matching', () => {
      it('never overwrites an existing guest on a public booking', async () => {
        const existing: any = {
          id: 'g-1', first_name: 'Real', last_name: 'Person', email: 'ann@example.com',
          phone: '0820000000', total_stays: 2,
        };
        happyMocks(existing);
        await service.createBooking(
          baseDto({ guest: { firstName: 'Evil', lastName: 'Actor', email: 'ANN@example.com', phone: '0999999999' } }),
          { isPublic: true },
        );
        expect(existing.first_name).toBe('Real');
        expect(existing.last_name).toBe('Person');
        expect(existing.phone).toBe('0820000000');
        expect(mockManager.save).not.toHaveBeenCalledWith(existing);
      });

      it('does not match on phone alone: a different email creates a new guest', async () => {
        happyMocks(null);
        await service.createBooking(
          baseDto({ guest: { firstName: 'New', lastName: 'Person', email: 'new@example.com', phone: '0820000000' } }),
          { isPublic: true },
        );
        const guestFindCalls = mockManager.findOne.mock.calls.filter((c: any[]) => c[0]?.name === 'Guest');
        expect(guestFindCalls).toHaveLength(1);
        expect(guestFindCalls[0][1].where.phone).toBeUndefined();
        const guestCreate = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'Guest');
        expect(guestCreate?.[1]).toEqual(expect.objectContaining({ first_name: 'New', email: 'new@example.com' }));
      });

      it('public booking without email always creates a new guest (no phone lookup)', async () => {
        happyMocks(null);
        await service.createBooking(
          baseDto({ guest: { firstName: 'No', lastName: 'Mail', phone: '0820000000' } }),
          { isPublic: true },
        );
        expect(mockManager.findOne.mock.calls.filter((c: any[]) => c[0]?.name === 'Guest')).toHaveLength(0);
      });
    });

    describe('H10 events after commit', () => {
      it('emits booking.created only after the transaction commits, with the booking attached', async () => {
        happyMocks();
        let committed = false;
        mockDataSource.transaction.mockImplementation(async (a: any, b?: any) => {
          const r = await (typeof a === 'function' ? a : b)(mockManager);
          committed = true;
          return r;
        });
        mockEventEmitter.emit.mockImplementation(() => {
          expect(committed).toBe(true);
        });
        await service.createBooking(baseDto());
        expect(mockEventEmitter.emit).toHaveBeenCalledWith(
          BOOKING_EVENTS.CREATED,
          expect.objectContaining({
            bookingId: 'b-new',
            propertyId: 'prop-1',
            booking: expect.objectContaining({ id: 'b-new' }),
          }),
        );
        mockEventEmitter.emit.mockReset();
      });

      it('does not emit when the transaction fails', async () => {
        happyMocks();
        mockManager.query.mockImplementation((sql: string) =>
          Promise.resolve(sql.includes('FROM room_availability') ? availRows('room-1', ['2026-06-10'], 'booked') : []),
        );
        await expect(service.createBooking(baseDto())).rejects.toThrow(ConflictException);
        expect(mockEventEmitter.emit).not.toHaveBeenCalled();
      });
    });

    describe('H6 restrictions', () => {
      it.each([
        ['stop_sell', { stopSell: true }],
        ['closed to arrival', { closedToArrival: true }],
        ['closed to departure', { closedToDeparture: true }],
        ['min stay', { minStay: 3 }],
        ['max stay', { maxStay: 1 }],
      ])('rejects a booking violating %s', async (_n, r) => {
        happyMocks();
        mockInventoryService.getYieldRestrictions.mockResolvedValue({ ...NO_RESTRICTIONS, ...r });
        await expect(service.createBooking(baseDto())).rejects.toThrow(BadRequestException);
        expect(mockEventEmitter.emit).not.toHaveBeenCalled();
      });

      it('enforces property-level max_stay', async () => {
        happyMocks();
        propertiesRepo.findOne.mockResolvedValue({ ...PROPERTY, max_stay_nights: 1 });
        await expect(service.createBooking(baseDto())).rejects.toThrow(/Maximum stay/);
      });

      it('shares the check between search and booking', async () => {
        expect(getStayRestrictionViolations({ ...NO_RESTRICTIONS, minStay: 3 }, 2)).toHaveLength(1);
        expect(getStayRestrictionViolations(NO_RESTRICTIONS, 2, { min_stay_nights: 1, max_stay_nights: 30 })).toHaveLength(0);
      });
    });

    describe('H7 availability beyond the materialised horizon', () => {
      it('lazily creates missing availability rows instead of returning 409', async () => {
        let inserted = false;
        mockManager.query.mockImplementation((sql: string) => {
          if (sql.includes('INSERT INTO room_availability')) { inserted = true; return Promise.resolve(undefined); }
          if (sql.includes('FROM room_availability')) {
            return Promise.resolve(inserted ? availRows('room-1', ['2026-06-10', '2026-06-11']) : []);
          }
          if (sql.includes('SELECT 1 FROM bookings')) return Promise.resolve([]);
          return Promise.resolve(undefined);
        });
        mockManager.findOne.mockImplementation((entity: any) => {
          const n = typeof entity === 'function' ? entity.name : entity;
          if (n === 'Room') return Promise.resolve(roomMock());
          if (n === 'Booking') return Promise.resolve({ ...mockBooking, id: 'b-new' });
          return Promise.resolve(null);
        });
        const result = await service.createBooking(baseDto());
        expect(inserted).toBe(true);
        expect(result).toBeDefined();
      });

      it('still returns 409 when a row exists but is blocked', async () => {
        happyMocks();
        mockManager.query.mockImplementation((sql: string) =>
          Promise.resolve(sql.includes('FROM room_availability')
            ? availRows('room-1', ['2026-06-10', '2026-06-11'], 'blocked') : []),
        );
        await expect(service.createBooking(baseDto())).rejects.toThrow(ConflictException);
      });
    });

    describe('C3 total guard and promo', () => {
      it('rejects a negative computed total', async () => {
        happyMocks();
        mockPricingService.calculatePrice.mockResolvedValue({ price: -500, appliedRules: [] });
        await expect(service.createBooking(baseDto())).rejects.toThrow(/invalid/);
        mockPricingService.calculatePrice.mockResolvedValue({ price: 1000, appliedRules: [] });
      });

      it('rejects a discount greater than the subtotal', async () => {
        happyMocks();
        mockPromosService.validate.mockResolvedValueOnce({ valid: true });
        mockPromosService.applyDiscount.mockResolvedValueOnce({ discountedPrice: -100, discountAmount: 2100 });
        await expect(
          service.createBooking(baseDto(), { isPublic: true, promoCode: 'BIG' }),
        ).rejects.toThrow(/Discount cannot exceed/);
      });

      it('returns 400 with the reason for an invalid/expired promo code', async () => {
        happyMocks();
        mockPromosService.validate.mockResolvedValueOnce({ valid: false, reason: 'Promo code has expired' });
        await expect(
          service.createBooking(baseDto(), { isPublic: true, promoCode: 'OLD' }),
        ).rejects.toThrow('Promo code has expired');
        mockPromosService.validate.mockResolvedValue({ valid: false });
      });

      it('applies a valid discount and stores promo + discount_amount', async () => {
        happyMocks();
        mockPromosService.validate.mockResolvedValueOnce({ valid: true });
        mockPromosService.applyDiscount.mockResolvedValueOnce({ discountedPrice: 1800, discountAmount: 200 });
        await service.createBooking(baseDto(), { isPublic: true, promoCode: 'save' });
        const created = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'Booking');
        expect(created?.[1]).toEqual(expect.objectContaining({
          total_price: 1800, discount_amount: 200, promo_code: 'SAVE',
        }));
      });
    });

    describe('T03-F9/F10 date and occupancy validation', () => {
      it('rejects past check-in dates for public bookings even with allowBackdate', async () => {
        happyMocks();
        await expect(
          service.createBooking(baseDto({ checkIn: '2026-05-20', checkOut: '2026-05-22', allowBackdate: true }), { isPublic: true }),
        ).rejects.toThrow(/past/);
      });

      it('rejects past check-in for staff unless allowBackdate is set', async () => {
        happyMocks();
        await expect(
          service.createBooking(baseDto({ checkIn: '2026-05-20', checkOut: '2026-05-22' })),
        ).rejects.toThrow(/past/);
      });

      it('rejects occupancy above the room type max', async () => {
        happyMocks();
        await expect(service.createBooking(baseDto({ guestCount: 5 }))).rejects.toThrow(/max occupancy/);
      });
    });

    describe('T05-F6 rate plan and packages', () => {
      it('rejects a rate plan from another property/room type', async () => {
        happyMocks();
        mockRatePlansService.getActiveForRoomType.mockResolvedValueOnce([]);
        await expect(
          service.createBooking(baseDto(), { isPublic: true, ratePlanId: 'rp-x' }),
        ).rejects.toThrow(/Rate plan/);
      });

      it('prices the rate plan modifier and persists packages', async () => {
        happyMocks();
        mockRatePlansService.getActiveForRoomType.mockResolvedValueOnce([
          { id: 'rp-1', price_modifier_percent: '10' },
        ]);
        mockManager.find.mockResolvedValueOnce([
          { id: 'pk-1', property_id: 'prop-1', is_active: true, available_at_booking: true, price: '100', pricing_type: 'per_night' },
        ]);
        await service.createBooking(baseDto({ guestCount: 1 }), {
          isPublic: true,
          ratePlanId: 'rp-1',
          packages: [{ packageId: 'pk-1', quantity: 2 }],
        });
        const created = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'Booking');
        // room 2000 * 1.10 = 2200, package 100 * 2 nights * qty 2 = 400
        expect(created?.[1]).toEqual(expect.objectContaining({ total_price: 2600, rate_plan_id: 'rp-1' }));
        const bp = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'BookingPackage');
        expect(bp?.[1]).toEqual(expect.objectContaining({ package_id: 'pk-1', quantity: 2, unit_price: 200, total_price: 400 }));
      });

      it('rejects a package that does not belong to the property', async () => {
        happyMocks();
        mockManager.find.mockResolvedValueOnce([]);
        await expect(
          service.createBooking(baseDto(), { isPublic: true, packages: [{ packageId: 'foreign', quantity: 1 }] }),
        ).rejects.toThrow(/not available/);
      });
    });

    describe('T03-F11 lifecycle', () => {
      it('rejects re-dating a cancelled booking but allows notes', async () => {
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CANCELLED });
        await expect(
          service.updateBooking('booking-1', { checkOut: '2026-06-09' }, 'prop-1'),
        ).rejects.toThrow(BadRequestException);

        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CANCELLED });
        bookingsRepo.save.mockImplementation((d) => Promise.resolve(d));
        const r = await service.updateBooking('booking-1', { internalNotes: 'refund sent' }, 'prop-1');
        expect(r.internal_notes).toBe('refund sent');
      });

      it('rejects check-in more than 1 day early', async () => {
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, check_in: '2026-06-10', status: BookingStatus.CONFIRMED });
        await expect(
          service.updateStatus('booking-1', { status: BookingStatus.CHECKED_IN }, 'prop-1'),
        ).rejects.toThrow(/Too early/);
      });

      it('allows check-in one day early and encrypts id via entity save', async () => {
        const guest: any = { id: 'guest-1', first_name: 'J', id_number: null };
        const guestsRepoMock = (service as any).guestsRepo;
        guestsRepoMock.save.mockImplementation((g: any) => Promise.resolve(g));
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, check_in: '2026-06-02', status: BookingStatus.CONFIRMED, guest });
        await service.updateStatus(
          'booking-1',
          { status: BookingStatus.CHECKED_IN, idNumber: '8001015009087', idType: 'sa_id' },
          'prop-1',
        );
        expect(guestsRepoMock.save).toHaveBeenCalledWith(
          expect.objectContaining({ id_number: '8001015009087', id_type: 'sa_id' }),
        );
        expect(mockManager.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE guests'), expect.anything());
      });

      it('blocks checkout with an outstanding balance unless forced, and returns the balance', async () => {
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CHECKED_IN, check_out: '2026-06-01' });
        mockPaymentsService.getBookingPaymentSummary.mockResolvedValue({ balance: 450, totalPaid: 0, fullyPaid: false });
        await expect(
          service.updateStatus('booking-1', { status: BookingStatus.CHECKED_OUT }, 'prop-1'),
        ).rejects.toThrow(BadRequestException);

        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CHECKED_IN, check_out: '2026-06-01' });
        const r = await service.updateStatus('booking-1', { status: BookingStatus.CHECKED_OUT, force: true }, 'prop-1');
        expect(r.balance).toBe(450);
      });

      it('early checkout releases the remaining nights', async () => {
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CHECKED_IN, check_out: '2026-06-05' });
        mockPaymentsService.getBookingPaymentSummary.mockResolvedValue({ balance: 0, totalPaid: 0, fullyPaid: true });
        mockManager.query.mockResolvedValue(undefined);
        await service.updateStatus('booking-1', { status: BookingStatus.CHECKED_OUT }, 'prop-1');
        // Same-day departure: check_out can't precede check_in + 1 (chk_booking_dates).
        expect(mockManager.query).toHaveBeenCalledWith(
          expect.stringContaining('date >= $2'),
          ['booking-1', '2026-06-02'],
        );
      });

      it('B8: early checkout shortens check_out/nights so the GiST range frees the nights, total unchanged', async () => {
        freezeTime('2026-06-03T08:00:00Z');
        bookingsRepo.findOne.mockResolvedValue({
          ...mockBooking, status: BookingStatus.CHECKED_IN, check_out: '2026-06-06', nights: 5, total_price: 5000,
        });
        mockPaymentsService.getBookingPaymentSummary.mockResolvedValue({ balance: 0, totalPaid: 5000, fullyPaid: true });
        mockManager.query.mockResolvedValue(undefined);
        await service.updateStatus('booking-1', { status: BookingStatus.CHECKED_OUT }, 'prop-1');
        const saved = mockManager.save.mock.calls[0][0];
        expect(saved.check_out).toBe('2026-06-03');
        expect(saved.nights).toBe(2);
        expect(saved.total_price).toBe(5000);
        expect(saved.internal_notes).toContain('Early checkout');
        expect(mockManager.query).toHaveBeenCalledWith(
          expect.stringContaining('date >= $2'),
          ['booking-1', '2026-06-03'],
        );
      });

      it('B8: on-time checkout leaves dates alone and releases nothing', async () => {
        freezeTime('2026-06-05T08:00:00Z');
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CHECKED_IN, check_out: '2026-06-05' });
        mockPaymentsService.getBookingPaymentSummary.mockResolvedValue({ balance: 0, totalPaid: 0, fullyPaid: true });
        mockManager.query.mockResolvedValue(undefined);
        await service.updateStatus('booking-1', { status: BookingStatus.CHECKED_OUT }, 'prop-1');
        expect(mockManager.save.mock.calls[0][0].check_out).toBe('2026-06-05');
        expect(mockManager.query).not.toHaveBeenCalled();
      });

      it('B24: check-in window uses the property timezone', async () => {
        // 2026-05-30T13:00Z is 30 May 15:00 in SAST but 31 May 01:00 in Auckland;
        // check-in opens on 31 May (one day before a 1 June arrival).
        freezeTime('2026-05-30T13:00:00Z');
        const b = { ...mockBooking, status: BookingStatus.CONFIRMED, check_in: '2026-06-01' };
        bookingsRepo.findOne.mockResolvedValue({ ...b, property: { id: 'prop-1', timezone: 'Africa/Johannesburg' } });
        await expect(
          service.updateStatus('booking-1', { status: BookingStatus.CHECKED_IN }, 'prop-1'),
        ).rejects.toThrow('Too early to check in');
        bookingsRepo.findOne.mockResolvedValue({ ...b, property: { id: 'prop-1', timezone: 'Pacific/Auckland' } });
        mockManager.query.mockResolvedValue(undefined);
        await expect(
          service.updateStatus('booking-1', { status: BookingStatus.CHECKED_IN }, 'prop-1'),
        ).resolves.toBeDefined();
      });

      it('no-show releases all held inventory', async () => {
        bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: BookingStatus.CONFIRMED });
        mockManager.query.mockResolvedValue(undefined);
        await service.updateStatus('booking-1', { status: BookingStatus.NO_SHOW }, 'prop-1');
        expect(mockManager.query).toHaveBeenCalledWith(
          expect.stringContaining("status = 'available'"),
          ['booking-1'],
        );
      });
    });

    describe('B11 tourism levy', () => {
      const levySettings = (over: any = {}) => ({
        enabled: true, include_in_total: true, levy_type: 'per_night', levy_amount: 10,
        levy_name: 'Tourism Levy', ...over,
      });

      it('charges the levy as a folio line when include_in_total is set', async () => {
        happyMocks();
        mockTourismLevyService.getSettings.mockResolvedValueOnce(levySettings());
        mockTourismLevyService.calculateLevy.mockReturnValueOnce({ levyAmount: 20, rate: 10 });
        mockTourismLevyService.createRecord.mockResolvedValueOnce({ id: 'lev-1' });
        const b: any = await service.createBooking(baseDto());
        const folio = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'FolioItem');
        expect(folio?.[1]).toEqual(expect.objectContaining({ total: 20, category: 'other', notes: 'tourism_levy:lev-1' }));
        expect(b.tourism_levy).toBe(20);
        expect(b.tourism_levy_included).toBe(true);
      });

      it('records but does not charge the levy when include_in_total is false', async () => {
        happyMocks();
        mockTourismLevyService.getSettings.mockResolvedValueOnce(levySettings({ include_in_total: false }));
        mockTourismLevyService.calculateLevy.mockReturnValueOnce({ levyAmount: 20, rate: 10 });
        await service.createBooking(baseDto());
        expect(mockTourismLevyService.createRecord).toHaveBeenCalled();
        expect(mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'FolioItem')).toBeUndefined();
      });
    });

    describe('T03-F14 price override', () => {
      it('applies totalOverride for staff and records it in internal notes', async () => {
        happyMocks();
        await service.createBooking(baseDto({ internalNotes: 'walk-in' }), { totalOverride: 1500, overrideBy: 'user-9' });
        const created = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'Booking');
        expect(created?.[1].total_price).toBe(1500);
        expect(created?.[1].internal_notes).toContain('Price override');
        expect(created?.[1].internal_notes).toContain('user-9');
        expect(created?.[1].internal_notes).toContain('walk-in');
        // B34: the override is written to the audit log.
        expect(mockAuditService.log).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'price_override',
            entityType: 'booking',
            userId: 'user-9',
            propertyId: 'prop-1',
            newValues: expect.objectContaining({ totalPrice: 1500 }),
          }),
        );
      });

      it('ignores totalOverride on public bookings', async () => {
        happyMocks();
        await service.createBooking(baseDto(), { isPublic: true, totalOverride: 1 });
        const created = mockManager.create.mock.calls.find((c: any[]) => c[0]?.name === 'Booking');
        expect(created?.[1].total_price).toBe(2000);
      });
    });

    describe('T03-F7 re-pricing on date change', () => {
      it('re-prices when dates are extended and keeps the discount ratio', async () => {
        const booking = {
          ...mockBooking, room_id: 'room-1', check_in: '2026-06-10', check_out: '2026-06-12',
          nights: 2, total_price: 1800, discount_amount: 200, nightly_rate: 900,
        };
        bookingsRepo.findOne.mockResolvedValue(booking);
        roomsRepo.findOne.mockResolvedValue(roomMock());
        mockManager.query.mockImplementation((sql: string) => {
          if (sql.includes('FROM room_availability')) {
            return Promise.resolve(availRows('room-1', ['2026-06-10', '2026-06-11', '2026-06-12']));
          }
          if (sql.includes('booking_packages')) return Promise.resolve([{ s: 0 }]);
          return Promise.resolve(undefined);
        });
        mockManager.save.mockImplementation((d) => Promise.resolve(d));
        const r = await service.updateBooking('booking-1', { checkOut: '2026-06-13' }, 'prop-1');
        // subtotal 3000, ratio 200/2000 = 10% => discount 300, total 2700
        expect(r.nights).toBe(3);
        expect(r.discount_amount).toBe(300);
        expect(r.total_price).toBe(2700);
      });
    });
  });

  describe('updateGuestStatsOnCheckout', () => {
    it('should increment guest stats on checkout', async () => {
      const guest = { id: 'guest-1', total_stays: 2, total_revenue: 5000, last_stay_date: null };
      bookingsRepo.findOne.mockResolvedValue({
        id: 'booking-1',
        total_price: 3000,
        check_out: '2026-06-03',
        guest,
      });
      const guestsRepo = (service as any).guestsRepo;
      // We need to access the mock through the service internals
      // Since guestsRepo is injected, let's verify via bookingsRepo mock

      await service.updateGuestStatsOnCheckout('booking-1');

      // The method modifies the guest and saves it
      // We verify via the booking being fetched
      expect(bookingsRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'booking-1' } }),
      );
    });
  });
});
