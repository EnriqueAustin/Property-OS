import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  AbandonedBookingService,
  ABANDONED_BOOKING_RECOVERY_EVENT,
  isValidRecoveryEmail,
} from './abandoned-booking.service';

jest.mock('../../common/locks/lock.service', () => ({
  runExclusive: (_k: string, _t: number, fn: () => any) => fn(),
}));

const repo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((d) => d),
  save: jest.fn((d) => Promise.resolve({ id: 'ab-1', ...d })),
});

describe('AbandonedBookingService (N4/B20)', () => {
  let abandoned: ReturnType<typeof repo>;
  let properties: ReturnType<typeof repo>;
  let roomTypes: ReturnType<typeof repo>;
  let events: { emit: jest.Mock; listenerCount: jest.Mock };
  let service: AbandonedBookingService;

  const body = (over: any = {}) => ({
    propertySlug: 'sea-view', email: 'Guest@Example.com', stepReached: 3,
    checkIn: '2099-01-01', checkOut: '2099-01-03', roomTypeId: 'rt-1', ...over,
  });

  beforeEach(() => {
    abandoned = repo();
    properties = repo();
    roomTypes = repo();
    events = { emit: jest.fn(), listenerCount: jest.fn().mockReturnValue(1) };
    service = new AbandonedBookingService(abandoned as any, events as any, properties as any, roomTypes as any);
    properties.findOne.mockResolvedValue({ id: 'prop-1' });
    roomTypes.findOne.mockResolvedValue({ id: 'rt-1' });
    abandoned.findOne.mockResolvedValue(null);
  });

  it('resolves the property by slug and requires it to be published', async () => {
    properties.findOne.mockResolvedValue(null);
    await expect(service.trackFromWidget(body())).rejects.toThrow(NotFoundException);
    expect(properties.findOne).toHaveBeenCalledWith({
      where: { slug: 'sea-view', is_active: true, is_published: true },
    });
  });

  it("rejects a room type from another property", async () => {
    roomTypes.findOne.mockResolvedValue(null);
    await expect(service.trackFromWidget(body())).rejects.toThrow(BadRequestException);
    expect(roomTypes.findOne).toHaveBeenCalledWith({ where: { id: 'rt-1', property_id: 'prop-1' } });
  });

  it('stores a normalised email and returns a minimal response', async () => {
    const res = await service.trackFromWidget(body());
    expect(res).toEqual({ tracked: true });
    expect(abandoned.save).toHaveBeenCalledWith(
      expect.objectContaining({ property_id: 'prop-1', email: 'guest@example.com' }),
    );
  });

  it('does not re-track an address already emailed recently', async () => {
    abandoned.findOne.mockResolvedValueOnce({ id: 'old', recovery_status: 'email_sent' });
    expect(await service.trackFromWidget(body())).toEqual({ tracked: false });
    expect(abandoned.save).not.toHaveBeenCalled();
  });

  it('validates recovery emails', () => {
    expect(isValidRecoveryEmail('a@b.co')).toBe(true);
    expect(isValidRecoveryEmail('a@b')).toBe(false);
    expect(isValidRecoveryEmail('a b@c.com')).toBe(false);
  });

  describe('sendRecoveryEmails', () => {
    const row = (over: any = {}) => ({
      id: 'r', property_id: 'prop-1', email: 'g@example.com', check_in: '2099-01-01',
      check_out: '2099-01-03', room_type_id: 'rt-1', recovery_status: 'abandoned', ...over,
    });

    it('only emits for real widget rows with a valid email', async () => {
      abandoned.find.mockResolvedValue([
        row(), row({ id: 'bad', email: 'nope' }), row({ id: 'nodates', check_in: null }),
        row({ id: 'past', check_in: '2000-01-01' }),
      ]);
      await service.sendRecoveryEmails();
      expect(events.emit).toHaveBeenCalledTimes(1);
      expect(events.emit).toHaveBeenCalledWith(ABANDONED_BOOKING_RECOVERY_EVENT, expect.objectContaining({ email: 'g@example.com' }));
      expect(abandoned.save).toHaveBeenCalledTimes(1);
    });

    it('leaves rows untouched when nothing listens for the event', async () => {
      events.listenerCount.mockReturnValue(0);
      abandoned.find.mockResolvedValue([row()]);
      await service.sendRecoveryEmails();
      expect(events.emit).not.toHaveBeenCalled();
      expect(abandoned.save).not.toHaveBeenCalled();
    });
  });
});
