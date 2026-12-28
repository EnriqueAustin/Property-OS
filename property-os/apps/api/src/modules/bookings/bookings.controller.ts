import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { GuestAccessService } from './guest-access/guest-access.service';
import { Throttle } from '@nestjs/throttler';
import { BookingsService } from './bookings.service';
import { AbandonedBookingService } from './abandoned-booking.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import {
  GuestSessionGuard,
  guestSessionOf,
} from './guest-access/guest-session.guard';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { CreateBookingDto } from './dto/create-booking.dto';
import { PublicBookingDto, PublicAvailabilityQueryDto, OnlineCheckInDto } from './dto/public-booking.dto';
import {
  CancelBookingDto,
  UpdateBookingDto,
  UpdateStatusDto,
} from './dto/update-booking.dto';
import {
  PublicPaymentInitiateDto,
  GuestCancelBookingDto,
  GuestModifyBookingDto,
  TrackBookingProgressDto,
} from './dto/guest-portal.dto';
import { maskBookingResponse } from '../guests/pii-mask.util';

/** Every staff/public booking response masks guest.id_number (B4). */
async function masked<T>(p: Promise<T>): Promise<T> {
  return maskBookingResponse(await p);
}

@Controller()
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly abandonedBookings: AbandonedBookingService,
    private readonly guestAccess: GuestAccessService,
  ) {}

  // --- Admin endpoints (auth required) ------------------------------------

  @Post('properties/:propertyId/bookings/create')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  create(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: CreateBookingDto,
    @Req() req: any,
  ) {
    dto.propertyId = propertyId;
    let totalOverride: number | undefined;
    if (dto.totalOverride != null) {
      if (!req.propertyUser?.hasPermission(Permission.PAYMENTS_MANAGE)) {
        throw new ForbiddenException('Price overrides require the payments:manage permission');
      }
      totalOverride = dto.totalOverride;
    }
    return masked(this.bookings.createBooking(dto, {
      totalOverride,
      ratePlanId: dto.ratePlanId,
      packages: dto.packages,
      overrideBy: req.user?.userId ?? req.user?.sub,
    }));
  }

  @Get('properties/:propertyId/bookings')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_VIEW)
  list(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query() query: any,
  ) {
    return masked(this.bookings.listBookings(propertyId, query));
  }

  @Get('properties/:propertyId/bookings/:bookingId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_VIEW)
  getOne(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    return masked(this.bookings.getBooking(bookingId, propertyId));
  }

  @Get('properties/:propertyId/bookings/group/:groupId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_VIEW)
  getGroup(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return masked(this.bookings.getBookingGroup(groupId, propertyId));
  }

  @Patch('properties/:propertyId/bookings/:bookingId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  update(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() dto: UpdateBookingDto,
  ) {
    return masked(this.bookings.updateBooking(bookingId, dto, propertyId));
  }

  @Patch('properties/:propertyId/bookings/:bookingId/status')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  updateStatus(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return masked(this.bookings.updateStatus(bookingId, dto, propertyId));
  }

  @Post('properties/:propertyId/bookings/:bookingId/cancel')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  cancel(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() dto: CancelBookingDto,
  ) {
    return masked(this.bookings.cancelBooking(bookingId, dto, propertyId));
  }

  @Post('properties/:propertyId/bookings/group/:groupId/cancel')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  cancelGroup(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: CancelBookingDto,
  ) {
    return masked(this.bookings.cancelBookingGroup(groupId, dto, propertyId));
  }

  // --- Public endpoints (no auth) -----------------------------------------

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/properties/:slug')
  publicProperty(@Param('slug') slug: string) {
    return this.bookings.getPublicProperty(slug);
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/properties/:slug/guestbook')
  publicGuestbook(@Param('slug') slug: string, @Req() req: any) {
    // Optional guest session: only unlocks the wifi password.
    const session = new GuestSessionGuard().verifyOptional(req);
    return this.bookings.getGuestbook(slug, session?.bookingId);
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/properties/:slug/rate-plans')
  publicRatePlans(@Param('slug') slug: string) {
    return this.bookings.getPublicRatePlans(slug);
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/properties/:slug/availability')
  publicAvailability(
    @Param('slug') slug: string,
    @Query() q: PublicAvailabilityQueryDto,
  ) {
    return this.bookings.checkPublicAvailability(
      slug,
      q.checkIn,
      q.checkOut,
      q.guests,
    );
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Post('public/bookings')
  async publicBooking(@Body() dto: PublicBookingDto, @Req() req: any) {
    const result = await masked(
      this.bookings.createPublicBooking(dto, { ip: req.ip, userAgent: req.headers['user-agent'] }),
    );
    const bookingId = result.bookings?.[0]?.id ?? result.id;
    return { ...result, guestSession: await this.guestAccess.issueFirstSession(bookingId) };
  }

  // Full booking details require a redeemed magic-link guest session (audit S4).
  // The booking is identified by the signed session, not the request body.
  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/bookings/details')
  guestBookingDetails(@Req() req: any) {
    const session = guestSessionOf(req);
    return this.bookings.lookupBooking(
      session.referenceNumber,
      session.email,
    );
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/payments/initiate')
  publicPaymentInitiate(
    @Body() body: PublicPaymentInitiateDto,
    @Req() req: any,
  ) {
    const session = guestSessionOf(req);
    return this.bookings.initiatePublicPayment(
      session.referenceNumber,
      session.email,
      body.paymentType,
    );
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/bookings/cancel')
  guestCancel(@Body() body: GuestCancelBookingDto, @Req() req: any) {
    const session = guestSessionOf(req);
    return masked(this.bookings.guestCancelBooking(
      session.referenceNumber,
      session.email,
      body.reason,
      body.cancelGroup,
    ));
  }

  // Session-gated like the other portal mutations (audit N5).
  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/bookings/check-in')
  onlineCheckIn(@Body() dto: OnlineCheckInDto, @Req() req: any) {
    const session = guestSessionOf(req);
    return this.bookings.onlineCheckIn(session.referenceNumber, session.email, dto);
  }

  // --- Abandoned booking recovery ---

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/bookings/track-progress')
  trackBookingProgress(@Body() body: TrackBookingProgressDto) {
    return this.abandonedBookings.trackFromWidget(body);
  }

  @Get('properties/:propertyId/abandoned-bookings/stats')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.REPORTS_VIEW)
  abandonedStats(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
  ) {
    return this.abandonedBookings.getStats(propertyId);
  }

  @Get('properties/:propertyId/abandoned-bookings')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.BOOKINGS_VIEW)
  abandonedList(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('status') status?: string,
  ) {
    return this.abandonedBookings.listAbandoned(propertyId, status);
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Patch('public/bookings/modify')
  guestModifyBooking(@Body() body: GuestModifyBookingDto, @Req() req: any) {
    const session = guestSessionOf(req);
    return this.bookings.guestModifyBooking(
      session.referenceNumber,
      session.email,
      {
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        guestCount: body.guestCount,
        specialRequests: body.specialRequests,
      },
    );
  }
}
