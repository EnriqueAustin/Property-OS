import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InvoicesService } from './invoices.service';
import { Throttle } from '@nestjs/throttler';
import { CreateCreditNoteDto, GenerateInvoiceDto, PublicInvoiceLookupQueryDto } from './dto/invoice.dto';
import { PropertyGuard } from '../../common/guards/property.guard';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';

@Controller()
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Post('properties/:propertyId/bookings/:bookingId/invoice')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_MANAGE)
  async generate(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() body: GenerateInvoiceDto,
  ) {
    const invoice = await this.invoices.generateInvoice(propertyId, bookingId, body as any);
    // camelCase alias kept for the dashboard's "Generate invoice" result banner
    return { ...invoice, invoiceNumber: invoice.invoice_number };
  }

  @Get('properties/:propertyId/invoices')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_VIEW)
  list(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query() query: any,
  ) {
    return this.invoices.listInvoices(propertyId, query);
  }

  @Get('properties/:propertyId/invoices/by-number/:invoiceNumber')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_VIEW)
  getByNumberForProperty(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('invoiceNumber') invoiceNumber: string,
  ) {
    return this.invoices.getInvoiceByNumberForProperty(invoiceNumber, propertyId);
  }

  @Get('properties/:propertyId/invoices/:invoiceId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_VIEW)
  getOne(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
  ) {
    return this.invoices.getInvoice(invoiceId, propertyId);
  }

  /** Public guest lookup: ?propertySlug=&email= required; minimal guest-safe DTO (B2). */
  @Public()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Get('invoices/by-number/:invoiceNumber')
  async getByNumber(
    @Param('invoiceNumber') invoiceNumber: string,
    @Query() query: PublicInvoiceLookupQueryDto,
  ) {
    if (!invoiceNumber || invoiceNumber.length > 30) {
      throw new BadRequestException('Invalid invoice number');
    }
    return this.invoices.getInvoiceByNumber(invoiceNumber, query.email, query.propertySlug);
  }

  @Patch('properties/:propertyId/invoices/:invoiceId/cancel')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_MANAGE)
  cancel(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
  ) {
    return this.invoices.cancelInvoice(invoiceId, propertyId);
  }

  @Get('properties/:propertyId/bookings/:bookingId/invoice')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_VIEW)
  getForBooking(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    return this.invoices.getInvoiceForBooking(bookingId, propertyId);
  }

  @Post('properties/:propertyId/bookings/:bookingId/invoice/send')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_MANAGE)
  sendInvoice(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    return this.invoices.sendInvoiceEmail(propertyId, bookingId);
  }

  @Post('properties/:propertyId/bookings/:bookingId/credit-note')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.PAYMENTS_MANAGE)
  creditNote(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() body: CreateCreditNoteDto,
  ) {
    return this.invoices.generateCreditNote(propertyId, bookingId, body.refundAmount, body.invoiceId);
  }
}
