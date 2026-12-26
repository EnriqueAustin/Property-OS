import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { WebsiteEnquiryDto } from './dto/enquiry.dto';
import { AcceptQuoteDto } from './dto/quote.dto';
import { EnquiriesService } from './enquiries.service';
import { QuotesService } from './quotes.service';

@Public()
@Controller('public')
export class PublicEnquiriesController {
  constructor(
    private readonly enquiries: EnquiriesService,
    private readonly quotes: QuotesService,
  ) {}

  @Post('properties/:slug/enquiries')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  create(@Param('slug') slug: string, @Body() dto: WebsiteEnquiryDto) {
    return this.enquiries.createFromWebsite(slug, dto);
  }

  @Get('quotes/:token')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  view(@Param('token') token: string) {
    return this.quotes.publicView(token);
  }

  @Post('quotes/:token/accept')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  accept(
    @Param('token') token: string,
    @Body() dto: AcceptQuoteDto,
    @Req() req: Request,
  ) {
    return this.quotes.accept(token, dto, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}
