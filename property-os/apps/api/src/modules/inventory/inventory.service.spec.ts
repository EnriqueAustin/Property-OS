import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { InventoryService } from './inventory.service';
import { RoomType } from './entities/room-type.entity';
import { RoomAmenity } from './entities/room-amenity.entity';
import { Room } from './entities/room.entity';
import { RoomAvailability, AvailabilityStatus } from './entities/room-availability.entity';
import { RatePeriod } from './entities/rate-period.entity';

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => data),
  save: jest.fn((data) => ({ id: 'new-id', ...data })),
  remove: jest.fn(),
  update: jest.fn(),
  createQueryBuilder: jest.fn(() => ({
    update: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue([]),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
    getOne: jest.fn().mockResolvedValue(null),
    getCount: jest.fn().mockResolvedValue(0),
    execute: jest.fn().mockResolvedValue({ affected: 3 }),
  })),
});

const mockManager = {
  query: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn((_, data) => data),
  save: jest.fn((data) => ({ id: 'new-id', ...data })),
  delete: jest.fn(),
};

const mockDataSource = {
  query: jest.fn(),
  transaction: jest.fn((cb) => cb(mockManager)),
};

describe('InventoryService', () => {
  let service: InventoryService;
  let roomTypesRepo: ReturnType<typeof mockRepo>;
  let roomsRepo: ReturnType<typeof mockRepo>;
  let availabilityRepo: ReturnType<typeof mockRepo>;
  let ratePeriodRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    roomTypesRepo = mockRepo();
    roomsRepo = mockRepo();
    availabilityRepo = mockRepo();
    ratePeriodRepo = mockRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryService,
        { provide: getRepositoryToken(RoomType), useValue: roomTypesRepo },
        { provide: getRepositoryToken(RoomAmenity), useValue: mockRepo() },
        { provide: getRepositoryToken(Room), useValue: roomsRepo },
        { provide: getRepositoryToken(RoomAvailability), useValue: availabilityRepo },
        { provide: getRepositoryToken(RatePeriod), useValue: ratePeriodRepo },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
    jest.clearAllMocks();
  });

  describe('createRoomType', () => {
    it('should create a room type with amenities', async () => {
      const rt = { id: 'rt-1', name: 'Deluxe', property_id: 'prop-1' };
      mockManager.save.mockResolvedValueOnce(rt);
      mockManager.save.mockResolvedValueOnce([]);
      mockManager.findOne.mockResolvedValue({ ...rt, amenities: [{ amenity: 'WiFi' }], rooms: [] });

      const result = await service.createRoomType('prop-1', {
        name: 'Deluxe',
        base_price: 1000,
        max_occupancy: 2,
        amenities: [{ amenity: 'WiFi' }],
      });

      expect(result.name).toBe('Deluxe');
      expect(result.amenities).toHaveLength(1);
    });
  });

  describe('createRoom', () => {
    it('should create a room and populate 365 days of availability', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'rt-1', property_id: 'prop-1' });
      mockManager.save.mockResolvedValue({ id: 'room-1', name: 'Room 101' });
      mockManager.query.mockResolvedValue(undefined);

      const result = await service.createRoom('prop-1', {
        room_type_id: 'rt-1',
        name: 'Room 101',
      });

      expect(result.name).toBe('Room 101');
      expect(mockManager.query).toHaveBeenCalledWith(
        expect.stringContaining('generate_series'),
        expect.any(Array),
      );
    });

    it('should reject room for wrong property room type', async () => {
      mockManager.findOne.mockResolvedValue(null);

      await expect(
        service.createRoom('prop-1', { room_type_id: 'rt-wrong', name: 'Room 1' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('blockDates', () => {
    it('should block available dates', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1' });

      const result = await service.blockDates('prop-1', {
        room_id: 'room-1',
        start_date: '2026-07-01',
        end_date: '2026-07-03',
        reason: 'maintenance',
      });

      expect(result.blocked).toBe(3);
    });

    it('should reject when end_date < start_date', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1' });

      await expect(
        service.blockDates('prop-1', {
          room_id: 'room-1',
          start_date: '2026-07-05',
          end_date: '2026-07-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject when room does not belong to property', async () => {
      roomsRepo.findOne.mockResolvedValue(null);

      await expect(
        service.blockDates('prop-1', {
          room_id: 'room-wrong',
          start_date: '2026-07-01',
          end_date: '2026-07-03',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('unblockDates', () => {
    it('should unblock blocked dates', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1' });

      const result = await service.unblockDates('prop-1', {
        room_id: 'room-1',
        start_date: '2026-07-01',
        end_date: '2026-07-03',
      });

      expect(result.unblocked).toBe(3);
    });
  });

  describe('createRatePeriod', () => {
    beforeEach(() => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', property_id: 'prop-1' });
    });

    it('rejects a room_type_id that belongs to another property', async () => {
      roomTypesRepo.findOne.mockResolvedValue(null);
      await expect(
        service.createRatePeriod('prop-1', {
          room_type_id: 'foreign-rt',
          start_date: '2026-12-15',
          end_date: '2026-12-31',
          name: 'Cross tenant',
          price_override: 1500,
        }),
      ).rejects.toThrow('Room type does not belong to this property');
      expect(roomTypesRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'foreign-rt', property_id: 'prop-1' },
      });
    });

    it('allows a restriction-only period (stop-sell, no price)', async () => {
      const result = await service.createRatePeriod('prop-1', {
        room_type_id: 'rt-1',
        start_date: '2026-12-15',
        end_date: '2026-12-20',
        name: 'Closed',
        stop_sell: true,
      });
      expect(result).toBeDefined();
    });

    it('rejects an overlapping pricing period in the same scope', async () => {
      ratePeriodRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ name: 'Existing', start_date: '2026-12-01', end_date: '2026-12-31' }),
      });
      await expect(
        service.createRatePeriod('prop-1', {
          room_type_id: 'rt-1',
          start_date: '2026-12-15',
          end_date: '2026-12-31',
          name: 'Clash',
          price_modifier: 20,
        }),
      ).rejects.toThrow(/Overlaps/);
    });

    it('should create a rate period with price override', async () => {
      ratePeriodRepo.save.mockResolvedValue({
        id: 'rp-1',
        start_date: '2026-12-15',
        end_date: '2026-12-31',
        price_override: 1500,
      });

      const result = await service.createRatePeriod('prop-1', {
        room_type_id: 'rt-1',
        start_date: '2026-12-15',
        end_date: '2026-12-31',
        name: 'Christmas',
        price_override: 1500,
      });

      expect(result.price_override).toBe(1500);
    });

    it('should reject when neither price_override nor price_modifier set', async () => {
      await expect(
        service.createRatePeriod('prop-1', {
          room_type_id: 'rt-1',
          start_date: '2026-12-15',
          end_date: '2026-12-31',
          name: 'Empty',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject when end_date < start_date', async () => {
      await expect(
        service.createRatePeriod('prop-1', {
          room_type_id: 'rt-1',
          start_date: '2026-12-31',
          end_date: '2026-12-15',
          name: 'Invalid',
          price_override: 1000,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getEffectivePrice', () => {
    let mockGetOne: jest.Mock;

    beforeEach(() => {
      mockGetOne = jest.fn().mockResolvedValue(null);
      ratePeriodRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getOne: mockGetOne,
      });
    });

    it('should return base price when no rate period exists', async () => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', base_price: 800 });

      const result = await service.getEffectivePrice('rt-1', 'prop-1', '2026-06-15');
      expect(result).toBe(800);
    });

    it('should return overridden price when rate period applies', async () => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', base_price: 800 });
      mockGetOne.mockResolvedValue({ price_override: 1200, price_modifier: null });

      const result = await service.getEffectivePrice('rt-1', 'prop-1', '2026-12-25');
      expect(result).toBe(1200);
    });

    it('should apply percentage modifier when set', async () => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', base_price: 1000 });
      mockGetOne.mockResolvedValue({ price_override: null, price_modifier: 20 });

      const result = await service.getEffectivePrice('rt-1', 'prop-1', '2026-12-25');
      expect(result).toBe(1200);
    });

    it('should throw when room type not found', async () => {
      roomTypesRepo.findOne.mockResolvedValue(null);

      await expect(
        service.getEffectivePrice('rt-nope', 'prop-1', '2026-06-15'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateRoom (N3)', () => {
    it('rejects a room_type_id from another property', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1' });
      roomTypesRepo.findOne.mockResolvedValue(null);
      await expect(
        service.updateRoom('room-1', 'prop-1', { room_type_id: 'foreign-rt' }),
      ).rejects.toThrow(BadRequestException);
      expect(roomTypesRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'foreign-rt', property_id: 'prop-1' },
      });
      expect(roomsRepo.save).not.toHaveBeenCalled();
    });

    it('allows updates without a room_type_id', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1' });
      await service.updateRoom('room-1', 'prop-1', { name: 'Renamed' });
      expect(roomTypesRepo.findOne).not.toHaveBeenCalled();
      expect(roomsRepo.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed' }));
    });
  });

  describe('bulkUpdateAvailability (B12)', () => {
    it('skips nights held by live bookings when setting AVAILABLE and reports them', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1' });
      const held = [{ room_id: 'room-1', date: '2026-12-01', booking_id: 'b-1' }];
      const selectQb: any = availabilityRepo.createQueryBuilder();
      selectQb.getRawMany.mockResolvedValue(held);
      const updateQb: any = availabilityRepo.createQueryBuilder();
      updateQb.execute.mockResolvedValue({ affected: 4 });
      // service builds the update QB first, then the "held" select QB
      availabilityRepo.createQueryBuilder
        .mockReturnValueOnce(updateQb)
        .mockReturnValueOnce(selectQb);

      const result = await service.bulkUpdateAvailability('prop-1', {
        room_ids: ['room-1'],
        start_date: '2026-12-01',
        end_date: '2026-12-05',
        status: AvailabilityStatus.AVAILABLE,
      } as any);

      expect(result).toEqual({ updated: 4, skipped_count: 1, skipped: held });
      expect(updateQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('booking_id NOT IN (SELECT id FROM bookings'),
        expect.objectContaining({ liveStatuses: expect.arrayContaining(['confirmed', 'checked_in']) }),
      );
    });

    it('does not run the held-nights query for BLOCKED', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1' });
      const result = await service.bulkUpdateAvailability('prop-1', {
        room_ids: ['room-1'],
        start_date: '2026-12-01',
        end_date: '2026-12-05',
        status: AvailabilityStatus.BLOCKED,
      } as any);
      expect(result.skipped_count).toBe(0);
      expect(availabilityRepo.createQueryBuilder).toHaveBeenCalledTimes(1);
    });
  });

  describe('soft deletes (C9)', () => {
    it('deactivates a room with no upcoming bookings', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1', is_active: true });
      mockDataSource.query.mockResolvedValue([{ n: 0 }]);
      const res = await service.deleteRoom('room-1', 'prop-1');
      expect(res.is_active).toBe(false);
      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM bookings'),
        ['prop-1', ['room-1'], ['pending', 'confirmed', 'checked_in']],
      );
    });

    it('refuses to delete a room with upcoming bookings (409)', async () => {
      roomsRepo.findOne.mockResolvedValue({ id: 'room-1', property_id: 'prop-1', is_active: true });
      mockDataSource.query.mockResolvedValue([{ n: 2 }]);
      await expect(service.deleteRoom('room-1', 'prop-1')).rejects.toThrow(ConflictException);
      expect(roomsRepo.save).not.toHaveBeenCalled();
    });

    it('404s a room from another property', async () => {
      roomsRepo.findOne.mockResolvedValue(null);
      await expect(service.deleteRoom('room-x', 'prop-1')).rejects.toThrow(NotFoundException);
    });

    it('deactivates a room type and its rooms', async () => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', property_id: 'prop-1', is_active: true });
      roomsRepo.find.mockResolvedValue([{ id: 'room-1' }, { id: 'room-2' }]);
      mockDataSource.query.mockResolvedValue([{ n: 0 }]);
      const res = await service.deleteRoomType('rt-1', 'prop-1');
      expect(res.is_active).toBe(false);
      expect(roomsRepo.update).toHaveBeenCalledWith(
        { room_type_id: 'rt-1', property_id: 'prop-1' },
        { is_active: false },
      );
    });

    it('refuses to delete a room type whose rooms have upcoming bookings (409)', async () => {
      roomTypesRepo.findOne.mockResolvedValue({ id: 'rt-1', property_id: 'prop-1', is_active: true });
      roomsRepo.find.mockResolvedValue([{ id: 'room-1' }]);
      mockDataSource.query.mockResolvedValue([{ n: 1 }]);
      await expect(service.deleteRoomType('rt-1', 'prop-1')).rejects.toThrow(ConflictException);
      expect(roomsRepo.update).not.toHaveBeenCalled();
      expect(roomTypesRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('deleteRatePeriod', () => {
    it('should delete an existing rate period', async () => {
      ratePeriodRepo.findOne.mockResolvedValue({ id: 'rp-1' });

      await service.deleteRatePeriod('rp-1', 'prop-1');
      expect(ratePeriodRepo.remove).toHaveBeenCalled();
    });

    it('should throw when rate period not found', async () => {
      ratePeriodRepo.findOne.mockResolvedValue(null);

      await expect(service.deleteRatePeriod('rp-nope', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });
});
