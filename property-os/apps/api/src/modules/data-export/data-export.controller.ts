import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { DataExportService, ExportTable } from './data-export.service';

/**
 * Tenant data export / offboarding. Owner-only by default (DATA_EXPORT is not
 * in the manager/staff defaults). Each table streams as CSV; `all.json` streams
 * a combined document. No zip library is installed, so individual endpoints are
 * provided instead of a single archive.
 */
@Controller('properties/:propertyId/export')
@UseGuards(PropertyGuard)
@RequirePermission(Permission.DATA_EXPORT)
@Throttle({ default: { ttl: 60000, limit: 20 } })
export class DataExportController {
  constructor(private readonly service: DataExportService) {}

  private userId(req: any): string | undefined {
    return req?.user?.userId ?? req?.user?.sub;
  }

  private async streamTable(
    table: ExportTable,
    propertyId: string,
    req: any,
    res: Response,
  ) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${table}-${propertyId}.csv"`,
    );
    await this.service.streamCsv(table, propertyId, (chunk) => res.write(chunk));
    await this.service.logExport(propertyId, this.userId(req), table, {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
    res.end();
  }

  @Get('bookings.csv')
  bookings(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    return this.streamTable('bookings', propertyId, req, res);
  }

  @Get('guests.csv')
  guests(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    return this.streamTable('guests', propertyId, req, res);
  }

  @Get('invoices.csv')
  invoices(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    return this.streamTable('invoices', propertyId, req, res);
  }

  @Get('payments.csv')
  payments(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    return this.streamTable('payments', propertyId, req, res);
  }

  @Get('rooms.csv')
  rooms(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    return this.streamTable('rooms', propertyId, req, res);
  }

  @Get('all.json')
  async all(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="export-${propertyId}.json"`,
    );
    await this.service.streamAllJson(propertyId, (chunk) => res.write(chunk));
    await this.service.logExport(propertyId, this.userId(req), 'all', {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
    res.end();
  }
}
