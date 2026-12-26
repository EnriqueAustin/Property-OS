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
  let bookingsService: { createBooking: jest.Mock; cancelBooking: jest.Mock };
  let channel: any;

  beforeEach(() => {
    revisionStore = new Map();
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
        if (where.channex_booking_id) {
          const match = [...revisionStore.values()]
            .filter(
              (r) =>
                r.channex_booking_id === where.channex_booking_id &&
                (!where.property_id || r.property_id === where.property_id) &&
                r.processing_status === ChannexRevisionProcessing.PROCESSED,
            )
            .pop();
          return Promise.resolve(match || null);
        }
        return Promise.resolve(null);
      }),
      create: jest.fn((data: any) => ({ ...data }) as ChannexRevision),
      save: jest.fn((rev: ChannexRevision) => {
        revisionStore.set(rev.revision_id, rev);
        return Promise.resolve(rev);
      }),
    };

    bookingsService = {
      createBooking: jest.fn().mockResolvedValue({ id: 'booking-1' }),
      cancelBooking: jest.fn().mockResolvedValue({ id: 'booking-1' }),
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
      {} as any, // propertiesRepo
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

  it('records a conflict (no SmartAlert) when no room is available (overbooking)', async () => {
    // Force findAvailableRoom to find nothing.
    (service as any).availabilityRepo.createQueryBuilder = jest.fn(() => qbReturning(3));
    const outcome = await service.processRevision(channel, newRevision('rev-9') as any);

    expect(outcome).toBe('conflict');
    expect(bookingsService.createBooking).not.toHaveBeenCalled();
    expect(revisionStore.get('rev-9')?.processing_status).toBe(
      ChannexRevisionProcessing.FAILED,
    );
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
