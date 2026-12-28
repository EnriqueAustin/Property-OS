import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Actor, PopiaService } from './popia.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import {
  GuestSessionGuard,
  guestSessionOf,
} from '../bookings/guest-access/guest-session.guard';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import {
  GrantConsentDto,
  WithdrawConsentDto,
  ConfirmErasureDto,
  CancelErasureDto,
  UpdateRetentionSettingsDto,
  EraseGuestDto,
} from './dto/consent.dto';

const actorOf = (req: any): Actor => ({
  userId: req.user?.userId ?? req.user?.sub,
  ipAddress: req.ip,
  userAgent: req.headers?.['user-agent'],
});

@Controller()
export class PopiaController {
  constructor(private readonly popia: PopiaService) {}

  // --- Public endpoints (guest-facing, no auth) ---

  // Consent changes act on the guest's own record, so they need the magic-link
  // guest session (UAT T07-F6). The booking is identified by the signed
  // session, never by a request-body reference/email, and public consent
  // never writes PII fields such as id_number.
  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/consent/grant')
  grantConsent(@Body() dto: GrantConsentDto, @Req() req: any) {
    const session = guestSessionOf(req);
    return this.popia.grantConsent(
      session.referenceNumber,
      session.email,
      dto.consentTypes,
      req.ip,
      req.headers['user-agent'],
    );
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/consent/withdraw')
  withdrawConsent(@Body() dto: WithdrawConsentDto, @Req() req: any) {
    const session = guestSessionOf(req);
    return this.popia.withdrawConsent(
      session.referenceNumber,
      session.email,
      dto.consentTypes,
    );
  }

  // Data export and erasure act on the guest's own PII, so they require a
  // redeemed magic-link guest session (audit S4/S5). The booking is identified
  // by the signed session, not a request body.
  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/data/export')
  exportData(@Req() req: any) {
    const session = guestSessionOf(req);
    return this.popia.exportGuestData(session.referenceNumber, session.email);
  }

  @Public()
  @UseGuards(GuestSessionGuard)
  @Throttle({ default: { ttl: 60000, limit: 3 } })
  @Post('public/data/erasure')
  requestErasure(@Req() req: any) {
    const session = guestSessionOf(req);
    return this.popia.requestErasure(session.referenceNumber, session.email);
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('public/data/erasure/confirm')
  confirmErasure(@Body() dto: ConfirmErasureDto) {
    return this.popia.confirmErasure(dto.token);
  }

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('public/data/erasure/cancel')
  cancelErasure(@Body() dto: CancelErasureDto) {
    return this.popia.cancelErasure(dto.referenceNumber, dto.email);
  }

  // --- Admin endpoints (auth required) ---

  @Get('properties/:propertyId/consents')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.GUESTS_VIEW)
  listConsents(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.popia.getPropertyConsents(propertyId, page ?? 1, limit ?? 20);
  }

  @Get('properties/:propertyId/consents/guest/:guestId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.GUESTS_VIEW)
  guestConsents(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('guestId', new ParseUUIDPipe()) guestId: string,
  ) {
    return this.popia.getGuestConsents(guestId, propertyId);
  }

  // Explicit, audited reveal of a guest's full ID number. Every other staff
  // response carries a masked value only (UAT T07-F1).
  @Get('properties/:propertyId/guests/:guestId/id-number')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.SETTINGS_MANAGE)
  revealIdNumber(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('guestId', new ParseUUIDPipe()) guestId: string,
    @Req() req: any,
  ) {
    return this.popia.revealIdNumber(propertyId, guestId, actorOf(req));
  }

  @Get('properties/:propertyId/guests/:guestId/data-export')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.DATA_EXPORT)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  exportForProperty(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('guestId', new ParseUUIDPipe()) guestId: string,
    @Req() req: any,
  ) {
    return this.popia.exportForProperty(propertyId, guestId, actorOf(req));
  }

  @Post('properties/:propertyId/guests/:guestId/erase')
  @HttpCode(200)
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.DATA_EXPORT)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  eraseForProperty(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('guestId', new ParseUUIDPipe()) guestId: string,
    @Body() dto: EraseGuestDto,
    @Req() req: any,
  ) {
    return this.popia.eraseForProperty(propertyId, guestId, dto, actorOf(req));
  }

  @Get('properties/:propertyId/data-retention')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.SETTINGS_VIEW)
  getRetention(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
  ) {
    return this.popia.getRetentionSettings(propertyId);
  }

  @Patch('properties/:propertyId/data-retention')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.SETTINGS_MANAGE)
  updateRetention(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: UpdateRetentionSettingsDto,
  ) {
    return this.popia.updateRetentionSettings(propertyId, dto);
  }
}
