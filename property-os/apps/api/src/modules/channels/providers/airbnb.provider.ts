import { Injectable, Logger } from '@nestjs/common';
import {
  ChannelProvider,
  ChannelAvailabilityUpdate,
  ChannelBooking,
  ChannelRateUpdate,
} from './channel-provider.interface';

/**
 * Airbnb is reached through the Channex channel manager (or the free iCal tier),
 * not a direct Airbnb API integration. Create a `channex` channel, link the
 * Channex property, and connect Airbnb from the Channex dashboard; or add an
 * `ical` channel and paste the Airbnb calendar URL. See docs/CHANNEX.md.
 *
 * This provider stays only so a legacy `airbnb` channel keeps compiling; it
 * performs no network calls and tells operators which route to use.
 */
@Injectable()
export class AirbnbProvider implements ChannelProvider {
  private readonly logger = new Logger(AirbnbProvider.name);
  readonly type = 'airbnb';

  private readonly notice =
    'Airbnb connects through the Channex channel manager, or via the free ' +
    'iCal tier. Add a "Channex" channel (full two-way sync) or an "iCal" channel.';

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
