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
import type { Request } from 'express';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PropertyGuard } from '../../common/guards/property.guard';
import { Permission } from '../../common/permissions/permissions.enum';
import type { PropertyUser } from '../properties/entities/property-user.entity';
import {
  CreateEnquiryDto,
  ListEnquiriesQueryDto,
  MarkLostDto,
  UpdateEnquiryDto,
} from './dto/enquiry.dto';
import { QuotePreviewDto, SendQuoteDto } from './dto/quote.dto';
import { EnquiriesService } from './enquiries.service';
import { QuotesService } from './quotes.service';

type StaffRequest = Request & {
  user?: { userId?: string; sub?: string };
  propertyUser?: PropertyUser;
};

const userIdOf = (req: StaffRequest) => req.user?.userId ?? req.user?.sub;

// Enquiries hold guests' contact details, so reading them also needs guests:view.
@Controller('properties/:propertyId/enquiries')
@UseGuards(PropertyGuard)
export class EnquiriesController {
  constructor(
    private readonly enquiries: EnquiriesService,
    private readonly quotes: QuotesService,
  ) {}

  @Get()
  @RequirePermission(Permission.BOOKINGS_VIEW, Permission.GUESTS_VIEW)
  list(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query() query: ListEnquiriesQueryDto,
  ) {
    return this.enquiries.list(propertyId, query);
  }

  @Post()
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  create(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: CreateEnquiryDto,
    @Req() req: StaffRequest,
  ) {
    return this.enquiries.create(propertyId, dto, userIdOf(req));
  }

  @Post('quote-preview')
  @HttpCode(200)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  preview(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: QuotePreviewDto,
  ) {
    return this.quotes.preview(propertyId, dto);
  }

  @Get(':enquiryId')
  @RequirePermission(Permission.BOOKINGS_VIEW, Permission.GUESTS_VIEW)
  get(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('enquiryId', new ParseUUIDPipe()) enquiryId: string,
  ) {
    return this.quotes.get(propertyId, enquiryId);
  }

  @Patch(':enquiryId')
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  update(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('enquiryId', new ParseUUIDPipe()) enquiryId: string,
    @Body() dto: UpdateEnquiryDto,
  ) {
    return this.enquiries.update(propertyId, enquiryId, dto);
  }

  @Post(':enquiryId/quotes')
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  sendQuote(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('enquiryId', new ParseUUIDPipe()) enquiryId: string,
    @Body() dto: SendQuoteDto,
    @Req() req: StaffRequest,
  ) {
    return this.quotes.send(propertyId, enquiryId, dto, {
      userId: userIdOf(req),
      canOverridePrice: !!req.propertyUser?.hasPermission(
        Permission.PAYMENTS_MANAGE,
      ),
    });
  }

  @Post(':enquiryId/lost')
  @HttpCode(200)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  markLost(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('enquiryId', new ParseUUIDPipe()) enquiryId: string,
    @Body() dto: MarkLostDto,
  ) {
    return this.enquiries.markLost(propertyId, enquiryId, dto.reason);
  }

  @Post(':enquiryId/reopen')
  @HttpCode(200)
  @RequirePermission(Permission.BOOKINGS_MANAGE)
  reopen(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('enquiryId', new ParseUUIDPipe()) enquiryId: string,
  ) {
    return this.enquiries.reopen(propertyId, enquiryId);
  }
}
