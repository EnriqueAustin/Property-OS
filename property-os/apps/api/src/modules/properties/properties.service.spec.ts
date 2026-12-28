import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PropertiesService } from './properties.service';
import { Property } from './entities/property.entity';
import { PropertyUser } from './entities/property-user.entity';
import { CacheService } from '../../common/cache/cache.service';

const mockProperty = {
  id: 'prop-1',
  name: 'Seaside Guesthouse',
  slug: 'seaside-guesthouse',
  description: 'A lovely guesthouse',
  property_type: 'guesthouse',
  is_active: true,
  is_published: true,
  min_stay_nights: 1,
  max_stay_nights: 21,
  advance_booking_days: 365,
  deposit_required: true,
  deposit_percentage: 50,
  cancellation_policy: 'Free cancellation 48h before check-in',
};

const mockPropertiesRepo = {
  findOne: jest.fn(),
  save: jest.fn(),
  create: jest.fn(),
};

const mockPropertyUsersRepo = {
  find: jest.fn(),
  findOne: jest.fn(),
};

const mockDataSource = {
  transaction: jest.fn(),
  query: jest.fn(),
};

const mockCache = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue(undefined),
  del: jest.fn().mockResolvedValue(undefined),
  delPattern: jest.fn().mockResolvedValue(undefined),
};

describe('PropertiesService', () => {
  let service: PropertiesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PropertiesService,
        { provide: getRepositoryToken(Property), useValue: mockPropertiesRepo },
        { provide: getRepositoryToken(PropertyUser), useValue: mockPropertyUsersRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: CacheService, useValue: mockCache },
      ],
    }).compile();

    service = module.get<PropertiesService>(PropertiesService);
    jest.clearAllMocks();
  });

  describe('listForUser', () => {
    it('should return properties linked to the user', async () => {
      mockPropertyUsersRepo.find.mockResolvedValue([
        { property: mockProperty, user_id: 'user-1', is_active: true, hasPermission: () => true },
      ]);

      const result = await service.listForUser('user-1');

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Seaside Guesthouse');
    });

    it('should return empty array when user has no properties', async () => {
      mockPropertyUsersRepo.find.mockResolvedValue([]);

      const result = await service.listForUser('user-2');
      expect(result).toHaveLength(0);
    });
  });

  describe('findOneForUser', () => {
    it('should return property when user has access', async () => {
      mockPropertyUsersRepo.findOne.mockResolvedValue({
        property: mockProperty,
        user_id: 'user-1',
        property_id: 'prop-1',
        hasPermission: () => true,
      });

      const result = await service.findOneForUser('user-1', 'prop-1');
      expect(result.id).toBe('prop-1');
    });

    it('hides the Wi-Fi password from members who do not deal with guests', async () => {
      mockPropertyUsersRepo.findOne.mockResolvedValue({
        property: { ...mockProperty, wifi_password: 'secret' },
        hasPermission: () => false,
      });
      expect((await service.findOneForUser('user-1', 'prop-1')).wifi_password).toBeNull();
    });

    it('should throw ForbiddenException when user has no access', async () => {
      mockPropertyUsersRepo.findOne.mockResolvedValue(null);

      await expect(
        service.findOneForUser('user-2', 'prop-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('update', () => {
    it('should update property fields', async () => {
      mockPropertiesRepo.findOne.mockResolvedValue({ ...mockProperty });
      mockPropertiesRepo.save.mockImplementation((p) => Promise.resolve(p));

      const result = await service.update('prop-1', { description: 'Updated description' });

      expect(result.description).toBe('Updated description');
    });

    it('picks a new address for a new name only while unpublished', async () => {
      const prop = { ...mockProperty, is_published: false };
      mockPropertiesRepo.findOne
        .mockResolvedValueOnce(prop)
        .mockResolvedValueOnce(null);
      mockPropertiesRepo.save.mockImplementation((p) => Promise.resolve(p));

      const result = await service.update('prop-1', { name: 'Mountain Lodge' });

      expect(result.slug).toBe('mountain-lodge');

      mockPropertiesRepo.findOne.mockResolvedValueOnce({ ...mockProperty, is_published: true });
      expect((await service.update('prop-1', { name: 'Other' })).slug).toBe(mockProperty.slug);
    });

    it('should throw NotFoundException for unknown property', async () => {
      mockPropertiesRepo.findOne.mockResolvedValue(null);

      await expect(
        service.update('unknown', { description: 'test' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getBookingSettings', () => {
    it('should return booking settings', async () => {
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);

      const result = await service.getBookingSettings('prop-1');

      expect(result.deposit_required).toBe(true);
      expect(result.deposit_percentage).toBe(50);
      expect(result.min_stay_nights).toBe(1);
    });

    it('should throw NotFoundException for unknown property', async () => {
      mockPropertiesRepo.findOne.mockResolvedValue(null);

      await expect(service.getBookingSettings('unknown')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateBookingSettings', () => {
    it('should update booking settings and return them', async () => {
      const prop = { ...mockProperty };
      mockPropertiesRepo.findOne.mockResolvedValue(prop);
      mockPropertiesRepo.save.mockImplementation((p) => Promise.resolve({ ...p, id: 'prop-1' }));

      mockPropertiesRepo.findOne.mockResolvedValue({
        ...prop,
        min_stay_nights: 2,
      });

      const result = await service.updateBookingSettings('prop-1', { min_stay_nights: 2 });

      expect(result.min_stay_nights).toBe(2);
    });
  });

  describe('getDashboard', () => {
    const today = '2026-03-10';
    const arrival = {
      id: 'b-1', reference_number: 'PO-1', check_in: today, check_out: '2026-03-12', nights: 2, guest_count: 2,
      status: 'confirmed', total_price: '2000.00', deposit_amount: '1000.00', expected_arrival_time: '15:00',
      online_check_in_completed: false, room_id: 'room-1', first_name: 'Ann', last_name: 'Smith', phone: '0821234567', room_name: 'Room 1',
    };
    const inHouse = {
      ...arrival, id: 'b-2', reference_number: 'PO-2', check_in: '2026-03-08', check_out: today, status: 'checked_in',
      room_id: 'room-2', room_name: 'Room 2', deposit_amount: '0',
    };

    function stubQueries() {
      mockPropertiesRepo.findOne.mockResolvedValue({ ...mockProperty, timezone: 'Africa/Johannesburg' });
      mockDataSource.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM bookings b') && sql.includes('b.check_out::text AS check_out') && sql.includes('ANY($3)')) return [arrival, inHouse];
        if (sql.includes('FROM folio_items')) return [];
        if (sql.includes('FROM payments') && sql.includes('booking_id = ANY')) {
          return [{ booking_id: 'b-1', payment_type: 'deposit', status: 'completed', amount: '400.00' }];
        }
        if (sql.includes('FROM housekeeping_tasks')) return [{ room_id: 'room-2' }];
        if (sql.includes('FROM rooms WHERE')) return [{ cnt: '5' }];
        if (sql.includes('FROM payments p') && sql.includes('SUM(p.amount)')) return [{ revenue: '1500' }];
        if (sql.includes('COUNT(*) AS cnt')) return [{ cnt: '3' }];
        return [];
      });
    }

    beforeEach(() => {
      mockCache.get.mockResolvedValue(null);
      mockCache.set.mockClear();
      mockDataSource.query.mockReset();
      jest.useFakeTimers({ now: new Date('2026-03-10T08:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    });
    afterEach(() => jest.useRealTimers());

    it('returns cached data for the same permission level', async () => {
      const cachedDashboard = { property: { id: 'prop-1', name: 'Cached' }, kpis: {} };
      mockCache.get.mockResolvedValue(cachedDashboard);

      const result = await service.getDashboard('prop-1', { canViewMoney: true, canViewBookings: true });

      expect(result).toEqual(cachedDashboard);
      expect(mockCache.get).toHaveBeenCalledWith('dashboard:prop-1:money');
      expect(mockDataSource.query).not.toHaveBeenCalled();
    });

    it('leaves guests out for members who may not see bookings', async () => {
      stubQueries();
      const result = await service.getDashboard('prop-1', { canViewMoney: true });
      expect([result.today.arrivals, result.today.inHouse, result.recent_bookings]).toEqual([[], [], []]);
    });

    it('caches money and no-money views under different keys', async () => {
      stubQueries();
      await service.getDashboard('prop-1', { canViewMoney: false, canViewBookings: true });
      expect(mockCache.set).toHaveBeenCalledWith('dashboard:prop-1:nomoney', expect.any(Object), 30);
    });

    it('builds the today payload with ledger balances, deposits and room readiness', async () => {
      stubQueries();

      const result = await service.getDashboard('prop-1', { canViewMoney: true, canViewBookings: true });

      expect(result.today.date).toBe(today);
      expect(result.today.arrivals).toHaveLength(1);
      expect(result.today.arrivals[0]).toMatchObject({
        bookingId: 'b-1', balanceDue: 1600, depositDue: 600, roomReady: true, guestName: 'Ann Smith',
      });
      expect(result.today.departures.map((d) => d.bookingId)).toEqual(['b-2']);
      expect(result.today.departures[0].roomReady).toBe(false);
      expect(result.today.inHouse.map((d) => d.bookingId)).toEqual(['b-2']);
      expect(result.attention).toEqual({ pendingDeposits: 3, unpaidInHouse: 1, roomsToClean: 1 });
      expect(result.next7).toHaveLength(7);
      expect(result.next7[0]).toEqual({ date: today, occupied: 0, totalRooms: 5 });
      expect(result.kpis.todays_checkins).toBe(1);
      expect(result.revenue).toEqual({ amount: 1500, periodStart: '2026-03-01', periodEnd: today, basis: 'payments_received' });
    });

    it('hides every money field without payments:view', async () => {
      stubQueries();

      const result = await service.getDashboard('prop-1', { canViewMoney: false, canViewBookings: true });

      expect(result.revenue).toBeNull();
      expect(result.kpis.revenue_mtd).toBeNull();
      expect(result.today.arrivals[0].balanceDue).toBeNull();
      expect(result.today.arrivals[0].depositDue).toBeNull();
      expect(result.recent_bookings.every((b) => b.totalPrice === null)).toBe(true);
      expect(result.booking_sources.every((b) => b.revenue === null)).toBe(true);
    });

    it('throws when the property does not exist', async () => {
      mockPropertiesRepo.findOne.mockResolvedValue(null);
      await expect(service.getDashboard('prop-1')).rejects.toThrow(NotFoundException);
    });
  });
});
