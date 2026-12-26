import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../common/decorators/public.decorator';
import { GuestAccessService } from './guest-access.service';
import {
  RequestAccessLinkDto,
  RedeemAccessLinkDto,
} from './dto/guest-access.dto';
import { BookingLookupDto } from '../dto/guest-portal.dto';

@Controller()
export class GuestAccessController {
  constructor(private readonly guestAccess: GuestAccessService) {}

  /**
   * Status-only lookup with reference + email. Returns no guest PII, pricing or
   * payment detail; the guest must request a magic link to manage the booking.
   */
  @Public()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/bookings/lookup')
  lookupBooking(@Body() body: BookingLookupDto) {
    return this.guestAccess.minimalLookup(
      body.referenceNumber,
      body.email,
    );
  }

  /**
   * Request a magic link. Always returns a generic 200 so the endpoint can't be
   * used to enumerate reference numbers or email addresses.
   */
  @Public()
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/bookings/access-link')
  requestAccessLink(@Body() body: RequestAccessLinkDto) {
    return this.guestAccess.requestAccessLink(
      body.referenceNumber,
      body.email,
    );
  }

  /** Exchange a one-time token for a short-lived guest session JWT. */
  @Public()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/bookings/access-link/redeem')
  redeemAccessLink(@Body() body: RedeemAccessLinkDto) {
    return this.guestAccess.redeemAccessLink(body.token);
  }
}
