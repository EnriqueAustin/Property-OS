import { NotFoundException } from '@nestjs/common';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';
import { ICalService } from './ical.service';
import { ChannelType } from './entities/channel.entity';

describe('iCal export (T05-F3, F14, F18)', () => {
  it('controller writes the raw text/calendar body, not the JSON envelope', async () => {
    const service = { getICalExportByToken: jest.fn().mockResolvedValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR') };
    const controller = new ChannelsController(service as any);
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.set = jest.fn().mockReturnValue(res);
    res.send = jest.fn().mockReturnValue(res);

    await controller.icalExport('tok', '11111111-1111-4111-8111-111111111111', res);

    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({ 'Content-Type': 'text/calendar; charset=utf-8' }),
    );
    expect(res.send).toHaveBeenCalledWith('BEGIN:VCALENDAR\r\nEND:VCALENDAR');
  });

  it('each VEVENT carries a DTSTAMP', () => {
    const ics = new ICalService().generateICalFeed('P', 'R', [
      { uid: 'u1', summary: 'Reserved', checkIn: '2027-01-01', checkOut: '2027-01-03' },
    ]);
    const event = ics.split('BEGIN:VEVENT')[1];
    expect(event).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
  });

  it('refuses a room type that belongs to another property', async () => {
    const channelsRepo = { findOne: jest.fn().mockResolvedValue({ id: 'c1', property_id: 'prop-1', type: ChannelType.ICAL, property: { name: 'P' } }) };
    const roomTypesRepo = { findOne: jest.fn().mockResolvedValue({ id: 'rt-x', property_id: 'prop-OTHER', name: 'Foreign' }) };
    const svc = new ChannelsService(
      channelsRepo as any, {} as any, {} as any, {} as any, {} as any,
      roomTypesRepo as any, {} as any, {} as any, {} as any, {} as any, new ICalService(),
    );
    await expect(svc.generateICalExport('c1', 'rt-x')).rejects.toThrow(NotFoundException);
  });
});
