import { BadRequestException } from '@nestjs/common';
import { validateExportParams } from './reports.controller';
import { CSV_REPORT_TYPES, PDF_REPORT_TYPES, PdfReportService } from './pdf-report.service';

describe('validateExportParams', () => {
  it('rejects a missing type (the C1 crash)', () => {
    expect(() => validateExportParams(undefined, '2026-01-01', '2026-01-31', PDF_REPORT_TYPES)).toThrow(
      BadRequestException,
    );
  });

  it('rejects an unknown type', () => {
    expect(() => validateExportParams('nope', '2026-01-01', '2026-01-31', PDF_REPORT_TYPES)).toThrow(
      BadRequestException,
    );
  });

  it('rejects refunds for CSV (unsupported there) but allows it for PDF', () => {
    expect(() => validateExportParams('refunds', '2026-01-01', '2026-01-31', CSV_REPORT_TYPES)).toThrow(
      BadRequestException,
    );
    expect(validateExportParams('refunds', '2026-01-01', '2026-01-31', PDF_REPORT_TYPES)).toEqual({
      start: '2026-01-01',
      end: '2026-01-31',
    });
  });

  it('rejects bad or reversed dates', () => {
    expect(() => validateExportParams('revenue', undefined, undefined, PDF_REPORT_TYPES)).toThrow(BadRequestException);
    expect(() => validateExportParams('revenue', '01/01/2026', '2026-01-31', PDF_REPORT_TYPES)).toThrow(
      BadRequestException,
    );
    expect(() => validateExportParams('revenue', '2026-02-01', '2026-01-31', PDF_REPORT_TYPES)).toThrow(
      BadRequestException,
    );
  });

  it('allows outstanding-balances without dates', () => {
    const r = validateExportParams('outstanding-balances', undefined, undefined, PDF_REPORT_TYPES);
    expect(r.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('PdfReportService', () => {
  it('rejects (does not crash) on an unknown type', async () => {
    const svc = new PdfReportService({} as any);
    await expect(svc.generatePdf('p', undefined as any, '2026-01-01', '2026-01-02')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects when a report query fails', async () => {
    const svc = new PdfReportService({
      occupancyReport: jest.fn().mockRejectedValue(new Error('db down')),
    } as any);
    await expect(svc.generatePdf('p', 'occupancy', '2026-01-01', '2026-01-02')).rejects.toThrow('db down');
  });

  it('renders a PDF buffer for a valid type', async () => {
    const svc = new PdfReportService({
      outstandingBalancesReport: jest.fn().mockResolvedValue({
        totalOutstanding: 0,
        bookingCount: 0,
        aging: { within7Days: 0, within30Days: 0, over30Days: 0 },
        bookings: [],
      }),
    } as any);
    const buf = await svc.generatePdf('p', 'outstanding-balances', '2026-01-01', '2026-01-02');
    expect(buf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
