import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ReportsService } from './reports.service';
import { CSV_REPORT_TYPES, PDF_REPORT_TYPES, PdfReportService } from './pdf-report.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { todayIn } from '../../common/dates';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates the shared export query params and throws 400 for bad input, so a
 * missing/invalid `type` can never reach the PDF/CSV generators (UAT finding C1).
 */
export function validateExportParams(
  type: string | undefined,
  startDate: string | undefined,
  endDate: string | undefined,
  allowedTypes: readonly string[],
): { start: string; end: string } {
  if (typeof type !== 'string' || !allowedTypes.includes(type)) {
    throw new BadRequestException(`type must be one of: ${allowedTypes.join(', ')}`);
  }
  // outstanding-balances is point-in-time and takes no date range.
  if (type === 'outstanding-balances' && !startDate && !endDate) {
    const today = todayIn();
    return { start: today, end: today };
  }
  if (
    typeof startDate !== 'string' ||
    typeof endDate !== 'string' ||
    !DATE_RE.test(startDate) ||
    !DATE_RE.test(endDate) ||
    isNaN(Date.parse(startDate)) ||
    isNaN(Date.parse(endDate))
  ) {
    throw new BadRequestException('startDate and endDate are required in YYYY-MM-DD format');
  }
  if (endDate < startDate) {
    throw new BadRequestException('endDate must be >= startDate');
  }
  return { start: startDate, end: endDate };
}

@Controller('properties/:propertyId/reports')
@UseGuards(PropertyGuard)
@Throttle({ default: { ttl: 60000, limit: 10 } })
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly pdfReports: PdfReportService,
  ) {}

  @Get('occupancy')
  @RequirePermission(Permission.REPORTS_VIEW)
  occupancy(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('groupBy') groupBy?: string,
  ) {
    return this.reports.occupancyReport(propertyId, startDate, endDate, groupBy);
  }

  @Get('revenue')
  @RequirePermission(Permission.REPORTS_VIEW)
  revenue(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('groupBy') groupBy?: string,
  ) {
    return this.reports.revenueReport(propertyId, startDate, endDate, groupBy);
  }

  @Get('bookings-by-source')
  @RequirePermission(Permission.REPORTS_VIEW)
  bookingsBySource(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.bookingsBySource(propertyId, startDate, endDate);
  }

  @Get('financial-summary')
  @RequirePermission(Permission.REPORTS_VIEW)
  financialSummary(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.financialSummary(propertyId, startDate, endDate);
  }

  @Get('tax')
  @RequirePermission(Permission.REPORTS_VIEW)
  taxReport(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('groupBy') groupBy?: string,
  ) {
    return this.reports.taxReport(propertyId, startDate, endDate, groupBy);
  }

  @Get('refunds')
  @RequirePermission(Permission.REPORTS_VIEW)
  refundReport(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.refundReport(propertyId, startDate, endDate);
  }

  @Get('outstanding-balances')
  @RequirePermission(Permission.REPORTS_VIEW)
  outstandingBalances(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
  ) {
    return this.reports.outstandingBalancesReport(propertyId);
  }

  @Get('payment-methods')
  @RequirePermission(Permission.REPORTS_VIEW)
  paymentMethods(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.paymentMethodBreakdown(propertyId, startDate, endDate);
  }

  @Get('kpi')
  @RequirePermission(Permission.REPORTS_VIEW)
  kpiReport(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.kpiReport(propertyId, startDate, endDate);
  }

  @Get('year-over-year')
  @RequirePermission(Permission.REPORTS_VIEW)
  yearOverYear(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('year') year: string,
  ) {
    const y = parseInt(year, 10) || new Date().getFullYear();
    return this.reports.yearOverYear(propertyId, y);
  }

  @Get('export/csv')
  @RequirePermission(Permission.REPORTS_VIEW)
  async exportCsv(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('type') type: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('groupBy') groupBy: string,
    @Res() res: Response,
  ) {
    const { start, end } = validateExportParams(type, startDate, endDate, CSV_REPORT_TYPES);
    const csv = await this.reports.exportCsv(propertyId, type, start, end, groupBy);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-report-${start}-to-${end}.csv"`);
    res.send(csv);
  }

  @Get('export/pdf')
  @RequirePermission(Permission.REPORTS_VIEW)
  async exportPdf(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('type') type: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('groupBy') groupBy: string,
    @Res() res: Response,
  ) {
    const { start, end } = validateExportParams(type, startDate, endDate, PDF_REPORT_TYPES);
    const pdf = await this.pdfReports.generatePdf(propertyId, type, start, end, groupBy);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-report-${start}-to-${end}.pdf"`);
    res.send(pdf);
  }
}
