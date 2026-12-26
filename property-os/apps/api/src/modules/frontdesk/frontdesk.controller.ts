import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FrontdeskService } from './frontdesk.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { AddFolioItemDto, MoveBookingDto, VoidFolioItemDto } from './dto/folio.dto';

const actorOf = (req: any) => ({
  userId: req.user?.userId ?? req.user?.sub,
  email: req.user?.email,
  role: req.propertyUser?.role,
});

@Controller('properties/:propertyId/frontdesk')
@UseGuards(PropertyGuard)
export class FrontdeskController {
  constructor(private readonly frontdesk: FrontdeskService) {}

  @Get('today')
  @RequirePermission(Permission.FRONTDESK_VIEW)
  todayBoard(@Param('propertyId', new ParseUUIDPipe()) propertyId: string) {
    return this.frontdesk.getTodayBoard(propertyId);
  }

  @Get('folio/:bookingId')
  @RequirePermission(Permission.FRONTDESK_VIEW)
  getFolio(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    return this.frontdesk.getBookingFolio(bookingId, propertyId);
  }

  @Post('folio')
  @RequirePermission(Permission.FRONTDESK_MANAGE)
  addFolioItem(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: AddFolioItemDto,
    @Req() req: any,
  ) {
    const userName = req.user?.email || req.user?.firstName || 'staff';
    return this.frontdesk.addFolioItem(propertyId, dto, userName, actorOf(req));
  }

  @Delete('folio/:itemId')
  @RequirePermission(Permission.FRONTDESK_MANAGE)
  deleteFolioItem(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Req() req: any,
  ) {
    return this.frontdesk.deleteFolioItem(itemId, propertyId, actorOf(req));
  }

  /** Void a payment / deposit line: owner or manager only, reason required, audited. */
  @Post('folio/:itemId/void')
  @RequirePermission(Permission.FRONTDESK_MANAGE)
  voidFolioItem(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body() dto: VoidFolioItemDto,
    @Req() req: any,
  ) {
    return this.frontdesk.voidFolioItem(itemId, propertyId, dto.reason, actorOf(req));
  }

  @Post('bookings/:bookingId/move')
  @RequirePermission(Permission.FRONTDESK_MANAGE)
  moveBooking(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() dto: MoveBookingDto,
    @Req() req: any,
  ) {
    return this.frontdesk.moveBooking(propertyId, bookingId, dto, actorOf(req));
  }

  @Post('folio/:bookingId/post-room-charges')
  @RequirePermission(Permission.FRONTDESK_MANAGE)
  postRoomCharges(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    return this.frontdesk.autoPostRoomCharges(bookingId, propertyId);
  }
}
