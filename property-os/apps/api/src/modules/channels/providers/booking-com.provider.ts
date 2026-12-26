import { Injectable, Logger } from '@nestjs/common';
import {
  ChannelProvider,
  ChannelAvailabilityUpdate,
  ChannelBooking,
  ChannelRateUpdate,
} from './channel-provider.interface';

/**
 * Booking.com is reached through the Channex channel manager, not a direct
 * Booking.com XML Connectivity integration (which requires months of per-OTA
 * certification). Create a `channex` channel, link the Channex property, and
 * connect Booking.com from the Channex dashboard. See docs/CHANNEX.md.
 *
 * This provider stays only so a legacy `booking_com` channel keeps compiling;
 * it performs no network calls and tells operators to migrate to Channex.
 */
@Injectable()
export class BookingComProvider implements ChannelProvider {
  private readonly logger = new Logger(BookingComProvider.name);
  readonly type = 'booking_com';

  private readonly notice =
    'Booking.com connects through the Channex channel manager. ' +
    'Add a "Channex" channel and connect Booking.com there.';

  async validateCredentials(_credentials: Record<string, any>): Promise<boolean> {
    this.logger.warn(this.notice);
    return false;
  }

  async pushAvailability(
    _credentials: Record<string, any>,
    _updates: ChannelAvailabilityUpdate[],
  ) {
    this.logger.log(this.notice);
    return { success: true, updatedCount: 0 };
  }

  async pushRates(
    _credentials: Record<string, any>,
    _updates: ChannelRateUpdate[],
  ) {
    this.logger.log(this.notice);
    return { success: true, updatedCount: 0 };
  }

  async fetchBookings(
    _credentials: Record<string, any>,
    _since: Date,
  ): Promise<ChannelBooking[]> {
    this.logger.log(this.notice);
    return [];
  }
}
