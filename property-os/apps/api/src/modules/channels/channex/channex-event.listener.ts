import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannexService } from './channex.service';
import { Channel, ChannelStatus, ChannelType } from '../entities/channel.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { Room } from '../../inventory/entities/room.entity';

/**
 * Pushes availability/rate updates to Channex when PropertyOS bookings change.
 *
 * Only reacts to bookings that originate inside PropertyOS (direct / walk-in /
 * phone / manual). Bookings that arrive *from* a channel already reflect the
 * OTA's state, so pushing them back would be redundant. Channel-type channels
 * other than Channex are handled by ChannelsEventListener via the provider
 * registry; Channex is not registered there, so there is no double push.
 */
@Injectable()
export class ChannexEventListener {
  private readonly logger = new Logger(ChannexEventListener.name);

  private static readonly INTERNAL_SOURCES = new Set([
    'direct',
    'walk_in',
    'phone',
    'manual',
  ]);

  constructor(
    private readonly channex: ChannexService,
    @InjectRepository(Channel)
    private readonly channelsRepo: Repository<Channel>,
    @InjectRepository(Booking)
    private readonly bookingsRepo: Repository<Booking>,
    @InjectRepository(Room)
    private readonly roomsRepo: Repository<Room>,
  ) {}

  @OnEvent('booking.created')
  async onBookingCreated(payload: { booking?: Booking; bookingId?: string; propertyId?: string }) {
    const booking = payload.booking ?? (await this.loadBooking(payload.bookingId));
    if (!booking) return;
    if (!ChannexEventListener.INTERNAL_SOURCES.has(String(booking.source))) return;
    await this.pushForBooking(booking);
  }

  @OnEvent('booking.cancelled')
  async onBookingCancelled(payload: { bookingId?: string; propertyId?: string }) {
    const booking = await this.loadBooking(payload.bookingId);
    if (!booking) return;
    await this.pushForBooking(booking);
  }

  @OnEvent('booking.modified')
  async onBookingModified(payload: { bookingId?: string; propertyId?: string }) {
    const booking = await this.loadBooking(payload.bookingId);
    if (!booking) return;
    if (!ChannexEventListener.INTERNAL_SOURCES.has(String(booking.source))) return;
    await this.pushForBooking(booking);
  }

  private async loadBooking(bookingId?: string): Promise<Booking | null> {
    if (!bookingId) return null;
    return this.bookingsRepo.findOne({ where: { id: bookingId } });
  }

  private async pushForBooking(booking: Booking): Promise<void> {
    const channels = await this.channelsRepo.find({
      where: {
        property_id: booking.property_id,
        type: ChannelType.CHANNEX,
        status: ChannelStatus.ACTIVE,
      },
      relations: ['mappings'],
    });
    if (channels.length === 0) return;

    const room = await this.roomsRepo.findOne({ where: { id: booking.room_id } });
    if (!room) return;

    for (const channel of channels) {
      if (!channel.channex_property_id) continue;
      const hasMapping = (channel.mappings || []).some(
        (m) => m.room_type_id === room.room_type_id && m.is_active && m.channex_room_type_id,
      );
      if (!hasMapping) continue;

      try {
        await this.channex.pushRoomTypeWindow(
          channel,
          room.room_type_id,
          booking.check_in,
          booking.check_out,
        );
      } catch (err: any) {
        this.logger.error(
          `Channex availability push failed for channel ${channel.id}: ${err.message}`,
        );
      }
    }
  }
}
