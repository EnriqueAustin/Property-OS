import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GuestsService } from './guests.service';
import { Guest } from './entities/guest.entity';
import { Booking } from './entities/booking.entity';

const mockGuest = {
  id: 'guest-1',
  property_id: 'prop-1',
  first_name: 'Sarah',
  last_name: 'Jones',
  email: 'sarah@example.com',
  phone: '+27821111111',
  country: 'ZA',
  total_stays: 3,
  total_revenue: 12000,
  id_number: '9001015009087',
};

const mockBooking = {
  id: 'booking-1',
  guest_id: 'guest-1',
  reference_number: 'POS-2026-0001',
  check_in: '2026-06-01',
  check_out: '2026-06-04',
  nights: 3,
  total_price: 6600,
  status: 'confirmed',
  source: 'direct',
  room: { name: 'Ocean View 1', room_type: { name: 'Deluxe Sea View Double' } },
};

const mockGuestsRepo = {
  createQueryBuilder: jest.fn(),
  findOne: jest.fn(),
  save: jest.fn(),
};

const mockBookingsRepo = {
  find: jest.fn(),
};

describe('GuestsService', () => {
  let service: GuestsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GuestsService,
        { provide: getRepositoryToken(Guest), useValue: mockGuestsRepo },
        { provide: getRepositoryToken(Booking), useValue: mockBookingsRepo },
      ],
    }).compile();

    service = module.get<GuestsService>(GuestsService);
    jest.clearAllMocks();
  });

  describe('listGuests', () => {
    it('should return paginated guests', async () => {
      const qb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({
          entities: [mockGuest],
          raw: [{ booking_count: '3', total_spent: '12000' }],
        }),
      };
      const countQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(1),
      };
      mockGuestsRepo.createQueryBuilder
        .mockReturnValueOnce(qb)
        .mockReturnValueOnce(countQb);

      const result = await service.listGuests('prop-1', { page: 1, limit: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(result.meta.page).toBe(1);
    });

    it('flags a repeat guest only from two or more completed stays', async () => {
      const rawRows = [{ booking_count: '3', stay_count: '1' }, { booking_count: '2', stay_count: '2' }];
      const qb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities: [mockGuest, mockGuest], raw: rawRows }),
      };
      const countQb = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), getCount: jest.fn().mockResolvedValue(2) };
      mockGuestsRepo.createQueryBuilder.mockReturnValueOnce(qb).mockReturnValueOnce(countQb);

      const result = await service.listGuests('prop-1', { page: 1, limit: 20 });

      expect(result.data.map((g) => g.isRepeatGuest)).toEqual([false, true]);
    });

    it('should apply search filter', async () => {
      const mainQb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities: [], raw: [] }),
      };
      const countQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
      };
      mockGuestsRepo.createQueryBuilder
        .mockReturnValueOnce(mainQb)
        .mockReturnValueOnce(countQb);

      await service.listGuests('prop-1', { search: 'sarah', page: 1, limit: 20 });

      expect(mainQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE'),
        { s: '%sarah%' },
      );
    });

    it('should cap limit at 100', async () => {
      const mainQb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities: [], raw: [] }),
      };
      const countQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
      };
      mockGuestsRepo.createQueryBuilder
        .mockReturnValueOnce(mainQb)
        .mockReturnValueOnce(countQb);

      await service.listGuests('prop-1', { page: 1, limit: 500 });

      expect(mainQb.limit).toHaveBeenCalledWith(100);
    });
  });

  describe('getGuest', () => {
    it('should return guest with booking history', async () => {
      mockGuestsRepo.findOne.mockResolvedValue(mockGuest);
      mockBookingsRepo.find.mockResolvedValue([mockBooking]);

      const result = await service.getGuest('guest-1', 'prop-1');

      expect(result.id).toBe('guest-1');
      expect(result.bookings).toHaveLength(1);
      expect(result.bookings[0].referenceNumber).toBe('POS-2026-0001');
      expect(result.bookings[0].roomName).toBe('Ocean View 1');
    });

    it('should throw NotFoundException for unknown guest', async () => {
      mockGuestsRepo.findOne.mockResolvedValue(null);

      await expect(service.getGuest('unknown', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateGuest', () => {
    it('should update and return the guest', async () => {
      const updated = { ...mockGuest, phone: '+27829999999' };
      mockGuestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      mockGuestsRepo.save.mockResolvedValue(updated);

      const result = await service.updateGuest('guest-1', { phone: '+27829999999' }, 'prop-1');

      expect(result.phone).toBe('+27829999999');
    });

    it('should throw NotFoundException for unknown guest', async () => {
      mockGuestsRepo.findOne.mockResolvedValue(null);

      await expect(
        service.updateGuest('unknown', { phone: '+27829999999' }, 'prop-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

describe('ID number masking (UAT T07-F1)', () => {
    it('masks id_number in the guest profile', async () => {
      mockGuestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      mockBookingsRepo.find.mockResolvedValue([]);
      const result: any = await service.getGuest('guest-1', 'prop-1');
      expect(result.id_number).toBe('*********9087');
      expect(JSON.stringify(result)).not.toContain('9001015009087');
    });

    it('masks id_number in the list', async () => {
      const qb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({
          entities: [{ ...mockGuest }],
          raw: [{ booking_count: '1', total_spent: '10' }],
        }),
      };
      const countQb = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), getCount: jest.fn().mockResolvedValue(1) };
      mockGuestsRepo.createQueryBuilder.mockReturnValueOnce(qb).mockReturnValueOnce(countQb);
      const result: any = await service.listGuests('prop-1', {});
      expect(result.data[0].id_number).toBe('*********9087');
    });
  });

  describe('exportMarketingList (UAT T07-F7)', () => {
    it('restricts to guests with an active marketing_email consent and neutralises formulas', async () => {
      const qb = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({
          entities: [{ ...mockGuest, first_name: '=HYPERLINK("x")' }],
          raw: [{ booking_count: '1', total_spent: '10', last_stay: new Date('2026-06-04T00:00:00Z') }],
        }),
      };
      mockGuestsRepo.createQueryBuilder.mockReturnValueOnce(qb);
      const csv = await service.exportMarketingList('prop-1');
      const conditions = qb.andWhere.mock.calls.map((c: any[]) => c[0]).join(' ');
      expect(conditions).toContain('guest_consents');
      expect(conditions).toContain('marketing_email');
      expect(conditions).toContain("c.status = 'granted'");
      expect(csv).toContain(`"'=HYPERLINK`);
      expect(csv).toContain('2026-06-04');
    });
  });
});
