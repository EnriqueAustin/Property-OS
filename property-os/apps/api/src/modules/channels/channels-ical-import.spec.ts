jest.mock('../../common/security/safe-fetch', () => ({
  safeFetch: jest.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve('ICS') }),
}));

import { ChannelsService } from './channels.service';
import { ChannelType, ChannelStatus } from './entities/channel.entity';
import { BookingStatus } from '../bookings/entities/booking.entity';
import {
  BOOKING_EVENTS,
  BookingCancelledEvent,
  BookingCreatedEvent,
} from '../bookings/events/booking.events';

/** B19 / B32: iCal import lifecycle and mapping choice. */
describe('ChannelsService iCal import (B19, B32)', () => {
  const channel = () => ({
    id: 'ch-1',
    property_id: 'prop-1',
    type: ChannelType.AIRBNB,
    status: ChannelStatus.ACTIVE,
    ical_import_url: 'https://airbnb.example/ical',
    mappings: [
      { id: 'm-1', room_type_id: 'rt-1', is_active: true, external_listing_id: 'L-111' },
      { id: 'm-2', room_type_id: 'rt-2', is_active: true, external_listing_id: 'L-222' },
    ],
  });
  const event = (o: any = {}) => ({
    uid: 'uid-1@airbnb', summary: 'Reserved', dtstart: '2099-01-10', dtend: '2099-01-12', ...o,
  });

  let channelsRepo: any, bookingsRepo: any, roomsRepo: any, availabilityRepo: any;
  let dataSource: any, emitter: any, ical: any, manager: any, missingQb: any;
  let service: ChannelsService;
  let order: string[];

  beforeEach(() => {
    order = [];
    channelsRepo = { findOne: jest.fn().mockResolvedValue(channel()), save: jest.fn((c) => c) };
    missingQb = {
      where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    bookingsRepo = { findOne: jest.fn().mockResolvedValue(null), update: jest.fn(), createQueryBuilder: jest.fn(() => missingQb) };
    roomsRepo = {
      find: jest.fn(({ where }: any) => Promise.resolve([{ id: `room-${where.room_type_id}`, room_type_id: where.room_type_id }])),
      findOne: jest.fn().mockResolvedValue({ id: 'room-rt-1', room_type_id: 'rt-1' }),
    };
    const freeQb = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), getCount: jest.fn().mockResolvedValue(0) };
    availabilityRepo = { createQueryBuilder: jest.fn(() => freeQb) };
    manager = {
      findOne: jest.fn().mockResolvedValue({ id: 'g-1', base_price: 500 }),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn((_e: any, d: any) => ({ ...d })),
      // TypeORM save mutates the entity and assigns its id.
      save: jest.fn((_e: any, d: any) => { if (d && !d.id) d.id = 'bk-new'; return Promise.resolve(d); }),
      upsert: jest.fn(),
      query: jest.fn(),
    };
    dataSource = {
      transaction: jest.fn(async (...args: any[]) => {
        const r = await args[args.length - 1](manager);
        order.push('commit');
        return r;
      }),
    };
    emitter = { emit: jest.fn(() => order.push('emit')) };
    ical = { parseICalFeed: jest.fn() };
    service = new ChannelsService(
      channelsRepo, {} as any, { create: (d: any) => d, save: (d: any) => d } as any,
      bookingsRepo, roomsRepo, {} as any, availabilityRepo, {} as any,
      dataSource, emitter, ical,
    );
  });

  it('emits booking.created after commit with a bookingId', async () => {
    ical.parseICalFeed.mockReturnValue([event()]);
    await service.syncICalImport('ch-1', 'prop-1');
    expect(order).toEqual(['commit', 'emit']);
    const [name, payload] = emitter.emit.mock.calls[0];
    expect(name).toBe(BOOKING_EVENTS.CREATED);
    expect(payload).toBeInstanceOf(BookingCreatedEvent);
    expect(payload.bookingId).toBe('bk-new');
    expect(payload.propertyId).toBe('prop-1');
  });

  it('uses the mapping whose external listing id matches the event', async () => {
    ical.parseICalFeed.mockReturnValue([event({ description: 'Listing L-222' })]);
    await service.syncICalImport('ch-1', 'prop-1');
    expect(roomsRepo.find).toHaveBeenCalledWith({ where: { room_type_id: 'rt-2', is_active: true } });
    expect(manager.create.mock.calls.find((c: any[]) => c[1]?.room_id)[1].room_id).toBe('room-rt-2');
  });

  it('cancels and releases a future booking whose UID left the feed', async () => {
    ical.parseICalFeed.mockReturnValue([event({ uid: 'other' })]);
    bookingsRepo.findOne.mockResolvedValue({ id: 'keep', check_in: '2099-01-10', check_out: '2099-01-12', status: BookingStatus.CONFIRMED });
    const gone = { id: 'bk-gone', property_id: 'prop-1', source_ref: 'uid-gone', status: BookingStatus.CONFIRMED };
    missingQb.getMany.mockResolvedValue([gone]);
    await service.syncICalImport('ch-1', 'prop-1');
    expect(gone.status).toBe(BookingStatus.CANCELLED);
    expect(manager.query.mock.calls[0][1]).toEqual(['bk-gone']);
    const cancelled = emitter.emit.mock.calls.find((c: any[]) => c[0] === BOOKING_EVENTS.CANCELLED);
    expect(cancelled[1]).toBeInstanceOf(BookingCancelledEvent);
  });

  it('links a booking brought in from a file instead of booking the stay again', async () => {
    ical.parseICalFeed.mockReturnValue([event()]);
    bookingsRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'bk-file', source_ref: 'import:abc' });
    await service.syncICalImport('ch-1', 'prop-1');
    expect(bookingsRepo.update).toHaveBeenCalledWith('bk-file', { source_ref: 'uid-1@airbnb' });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('never releases a file-imported booking because it is missing from the feed', async () => {
    ical.parseICalFeed.mockReturnValue([event()]);
    await service.syncICalImport('ch-1', 'prop-1');
    expect(missingQb.andWhere).toHaveBeenCalledWith("b.source_ref NOT LIKE 'import:%'");
  });

  it('rate parity compares against the priced rate, not base_price', async () => {
    const pricing = { calculatePrice: jest.fn().mockResolvedValue({ price: 1500, appliedRules: ['peak'] }) };
    const withPricing = new ChannelsService(
      { find: jest.fn().mockResolvedValue([{ id: 'ch-1', name: 'A', type: 'airbnb', rate_markup_percent: 0,
        mappings: [{ room_type_id: 'rt-1', is_active: true, rate_override: 1500 }] }]) } as any,
      {} as any, {} as any, {} as any, {} as any,
      { find: jest.fn().mockResolvedValue([{ id: 'rt-1', name: 'Deluxe', base_price: 1000 }]) } as any,
      {} as any, {} as any, dataSource, emitter, ical, pricing as any,
    );
    const [row] = await withPricing.getRateParity('prop-1', '2099-01-10');
    expect(pricing.calculatePrice).toHaveBeenCalledWith('prop-1', 'rt-1', 1000, '2099-01-10', 0, 1, 0);
    expect(row.roomType.pricedRate).toBe(1500);
    expect(row.channels[0].status).toBe('match');
  });

  it('moves an existing booking when the feed changes its dates', async () => {
    const existing: any = { id: 'bk-1', room_id: 'room-rt-1', nightly_rate: 500, check_in: '2099-01-10', check_out: '2099-01-12', status: BookingStatus.CONFIRMED };
    bookingsRepo.findOne.mockResolvedValue(existing);
    ical.parseICalFeed.mockReturnValue([event({ dtstart: '2099-01-11', dtend: '2099-01-14' })]);
    await service.syncICalImport('ch-1', 'prop-1');
    expect(existing.check_in).toBe('2099-01-11');
    expect(existing.check_out).toBe('2099-01-14');
    expect(existing.nights).toBe(3);
    expect(manager.upsert).toHaveBeenCalledTimes(3);
  });
});
