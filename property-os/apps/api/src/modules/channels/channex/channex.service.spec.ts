import { ConflictException } from '@nestjs/common';
import { ChannexService } from './channex.service';
import {
  ChannexRevision,
  ChannexRevisionProcessing,
} from '../entities/channex-revision.entity';
import { ChannelType, ChannelStatus } from '../entities/channel.entity';

function qbReturning(count: number) {
  return {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue([]),
    getCount: jest.fn().mockResolvedValue(count),
  };
}

describe('ChannexService — revision idempotency', () => {
  let service: ChannexService;
  let revisionStore: Map<string, ChannexRevision>;
  let bookingsService: Record<'createBooking' | 'cancelBooking' | 'getBooking' | 'getBookingGroup', jest.Mock>;
  let alerts: { raiseAlert: jest.Mock };
  let clock: number;
  let channel: any;

  beforeEach(() => {
    revisionStore = new Map();
    clock = 0;
    alerts = { raiseAlert: jest.fn() };
    channel = {
      id: 'ch-1',
      property_id: 'prop-1',
      type: ChannelType.CHANNEX,
      status: ChannelStatus.ACTIVE,
      channex_property_id: 'cx-prop-1',
      rate_markup_percent: 0,
      mappings: [
        {
          room_type_id: 'rt-1',
          is_active: true,
          channex_room_type_id: 'cx-rt-1',
          channex_rate_plan_id: 'cx-rp-1',
          sync_availability: true,
          sync_rates: true,
        },
      ],
    };

    const revisionsRepo = {
      findOne: jest.fn(({ where }: any) => {
        if (where.revision_id) {
          return Promise.resolve(revisionStore.get(where.revision_id) || null);
        }
        if (where.created_at) {
          const after = where.created_at.value as Date;
          return Promise.resolve([...revisionStore.values()].find((r) => r.created_at > after) || null);
        }
        if (where.channex_booking_id) {
          const match = [...revisionStore.values()]
            .filter(
              (r) =>
                r.channex_booking_id === where.channex_booking_id &&
                (!where.property_id || r.property_id === where.property_id) &&
                !!r.booking_id &&
                r.processing_status === ChannexRevisionProcessing.PROCESSED,
            )
            .pop();
          return Promise.resolve(match || null);
        }
        return Promise.resolve(null);
      }),
      create: jest.fn((data: any) => ({ ...data }) as ChannexRevision),
      save: jest.fn((rev: ChannexRevision) => {
        rev.created_at ??= new Date(++clock);
        revisionStore.set(rev.revision_id, rev);
        return Promise.resolve(rev);
      }),
    };

    bookingsService = {
      createBooking: jest.fn().mockResolvedValue({ id: 'booking-1' }),
      cancelBooking: jest.fn().mockResolvedValue({ id: 'booking-1' }),
      getBooking: jest.fn().mockResolvedValue({ id: 'booking-1', status: 'confirmed', group_id: null }),
      getBookingGroup: jest.fn(),
    };

    const roomsRepo = {
      find: jest.fn().mockResolvedValue([{ id: 'room-1', room_type_id: 'rt-1', is_active: true }]),
      count: jest.fn().mockResolvedValue(1),
    };
    const availabilityRepo = { createQueryBuilder: jest.fn(() => qbReturning(0)) };
    const roomTypesRepo = { findOne: jest.fn().mockResolvedValue({ id: 'rt-1', base_price: 1000 }) };

    service = new ChannexService(
      {} as any, // client
      { get: jest.fn() } as any, // config
      bookingsService as any,
      {} as any, // channelsRepo
      {} as any, // mappingsRepo
      {} as any, // syncLogsRepo
      revisionsRepo as any,
      roomsRepo as any,
      roomTypesRepo as any,
      availabilityRepo as any,
      { findOne: jest.fn().mockResolvedValue({ currency: 'ZAR' }) } as any, // propertiesRepo
      alerts as any,
    );
  });

  const newRevision = (revisionId: string, status = 'new') => ({
    id: revisionId,
    type: 'booking_revision',
    attributes: {
      unique_id: 'resv-1',
      revision_id: revisionId,
      status,
      property_id: 'cx-prop-1',
      ota_name: 'BookingCom',
      arrival_date: '2026-03-01',
      departure_date: '2026-03-03',
      customer: { name: 'Jane', surname: 'Doe', mail: 'jane@example.com' },
      rooms: [
        {
          room_type_id: 'cx-rt-1',
          rate_plan_id: 'cx-rp-1',
          checkin_date: '2026-03-01',
          checkout_date: '2026-03-03',
          occupancy: { adults: 2 },
        },
      ],
    },
  });

  it('creates a booking for a new revision', async () => {
    const outcome = await service.processRevision(channel, newRevision('rev-1') as any);
    expect(outcome).toBe('imported');
    expect(bookingsService.createBooking).toHaveBeenCalledTimes(1);
    expect(revisionStore.get('rev-1')?.processing_status).toBe(
      ChannexRevisionProcessing.PROCESSED,
    );
    expect(revisionStore.get('rev-1')?.booking_id).toBe('booking-1');
  });

  it('is idempotent — the same revision id is processed once', async () => {
    await service.processRevision(channel, newRevision('rev-1') as any);
    const second = await service.processRevision(channel, newRevision('rev-1') as any);

    expect(second).toBe('skipped');
    // createBooking only called for the first delivery.
    expect(bookingsService.createBooking).toHaveBeenCalledTimes(1);
  });

  it('cancels the existing booking on a cancellation revision', async () => {
    await service.processRevision(channel, newRevision('rev-1') as any);
    const outcome = await service.processRevision(
      channel,
      newRevision('rev-2', 'cancelled') as any,
    );

    expect(outcome).toBe('cancelled');
    expect(bookingsService.cancelBooking).toHaveBeenCalledWith(
      'booking-1',
      expect.objectContaining({ reason: expect.any(String) }),
      'prop-1',
    );
  });

  it('scopes prior-revision lookups by property (N8)', async () => {
    await service.processRevision(channel, newRevision('rev-1') as any);
    revisionStore.get('rev-1')!.property_id = 'other-prop';
    const outcome = await service.processRevision(
      channel,
      newRevision('rev-2', 'cancelled') as any,
    );
    expect(outcome).toBe('skipped');
    expect(bookingsService.cancelBooking).not.toHaveBeenCalled();
  });

  it('records a conflict and alerts the owner when no room is available (overbooking)', async () => {
    // Force findAvailableRoom to find nothing.
    (service as any).availabilityRepo.createQueryBuilder = jest.fn(() => qbReturning(3));
    const outcome = await service.processRevision(channel, newRevision('rev-9') as any);

    expect(outcome).toBe('conflict');
    expect(alerts.raiseAlert).toHaveBeenCalledTimes(1);
    expect(bookingsService.createBooking).not.toHaveBeenCalled();
    expect(revisionStore.get('rev-9')?.processing_status).toBe(
      ChannexRevisionProcessing.FAILED,
    );
  });

  it('does not bring back a booking that was cancelled while its first import kept failing', async () => {
    bookingsService.createBooking.mockRejectedValueOnce(new Error('connection lost'));
    expect(await service.processRevision(channel, newRevision('rev-1') as any)).toBe('failed');
    expect(await service.processRevision(channel, newRevision('rev-2', 'cancelled') as any)).toBe('skipped');

    expect(await service.processRevision(channel, newRevision('rev-1') as any)).toBe('skipped');
    expect(bookingsService.createBooking).toHaveBeenCalledTimes(1);
  });

  it('keeps the original booking when a change cannot be placed', async () => {
    await service.processRevision(channel, newRevision('rev-1') as any);
    (service as any).availabilityRepo.createQueryBuilder = jest.fn(() => qbReturning(1));

    expect(await service.processRevision(channel, newRevision('rev-2', 'modified') as any)).toBe('conflict');
    expect(bookingsService.cancelBooking).not.toHaveBeenCalled();
  });

  it('leaves a guest who has checked in alone and alerts the owner', async () => {
    await service.processRevision(channel, newRevision('rev-1') as any);
    bookingsService.getBooking.mockResolvedValue({ id: 'booking-1', status: 'checked_in' });

    expect(await service.processRevision(channel, newRevision('rev-2', 'modified') as any)).toBe('conflict');
    expect(bookingsService.createBooking).toHaveBeenCalledTimes(1);
  });

  it('books every room of a reservation at the price the guest agreed, and cancels them all', async () => {
    (service as any).roomsRepo.find.mockResolvedValue([{ id: 'room-1' }, { id: 'room-2' }]);
    bookingsService.createBooking.mockResolvedValue([{ id: 'b-1' }, { id: 'b-2' }]);
    const twoRooms: any = newRevision('rev-1');
    twoRooms.attributes.rooms.push(twoRooms.attributes.rooms[0]);
    twoRooms.attributes.amount = '1000.01';

    expect(await service.processRevision(channel, twoRooms)).toBe('imported');
    const [dto, opts] = bookingsService.createBooking.mock.calls[0];
    expect(dto.roomIds).toEqual(['room-1', 'room-2']);
    expect(opts.roomTotals).toEqual([500.01, 500]);

    const group = [{ id: 'b-1', status: 'confirmed', group_id: 'g' }, { id: 'b-2', status: 'confirmed', group_id: 'g' }];
    bookingsService.getBooking.mockResolvedValue(group[0]);
    bookingsService.getBookingGroup.mockResolvedValue(group);
    expect(await service.processRevision(channel, newRevision('rev-2', 'cancelled') as any)).toBe('cancelled');
    expect(bookingsService.cancelBooking.mock.calls.map((c) => c[0])).toEqual(['b-1', 'b-2']);
  });

  describe('acknowledging the feed', () => {
    const poll = async (error: Error) => {
      const client = {
        getBookingRevisionsFeed: jest.fn().mockResolvedValue({ data: [newRevision('rev-1')] }),
        ackBookingRevision: jest.fn(),
      };
      const saves = { create: (x: any) => x, save: jest.fn(async (x: any) => x) };
      Object.assign(service as any, { client, syncLogsRepo: saves, channelsRepo: saves });
      jest.spyOn(service as any, 'getChannexChannel').mockResolvedValue(channel);
      bookingsService.createBooking.mockRejectedValue(error);
      return { log: await service.pollRevisions('ch-1', 'prop-1'), client };
    };

    it('keeps a booking on offer when saving it failed', async () => {
      const { log, client } = await poll(new Error('connection lost'));
      expect(client.ackBookingRevision).not.toHaveBeenCalled();
      expect(log.status).toBe('failed');
    });

    it('acknowledges a booking the rules refuse, as a conflict', async () => {
      const { log, client } = await poll(new ConflictException('taken'));
      expect(client.ackBookingRevision).toHaveBeenCalledWith('rev-1');
      expect(log.conflicts_found).toBe(1);
    });
  });
});
