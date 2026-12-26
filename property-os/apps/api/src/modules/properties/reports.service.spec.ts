import { ReportsService } from './reports.service';

describe('ReportsService.outstandingBalancesReport (B14)', () => {
  const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

  function makeService(folio: any[], payments: any[]) {
    const dataSource: any = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM folio_items')) return folio;
        if (sql.includes('FROM payments')) return payments;
        return [
          { id: 'b1', reference_number: 'R1', check_in: future, total_price: '1000.00', currency: 'ZAR' },
          { id: 'b2', reference_number: 'R2', check_in: future, total_price: '500.00', currency: 'ZAR' },
        ];
      }),
    };
    const cache: any = { get: jest.fn(), set: jest.fn() };
    return new ReportsService(dataSource, cache);
  }

  it('includes folio charges and discounts in the balance (same ledger as the payment summary)', async () => {
    const service = makeService(
      [
        { booking_id: 'b1', category: 'minibar', is_credit: false, total: '200.00' },
        { booking_id: 'b1', category: 'discount', is_credit: true, total: '100.00' },
        // mirror lines are ignored
        { booking_id: 'b1', category: 'payment', is_credit: true, total: '300.00' },
      ],
      [
        { booking_id: 'b1', payment_type: 'deposit', status: 'completed', amount: '300.00' },
        { booking_id: 'b2', payment_type: 'full', status: 'completed', amount: '500.00' },
      ],
    );

    const report = await service.outstandingBalancesReport('prop-1');

    // b1: 1000 + 200 - 100 - 300 = 800 ; b2 fully paid -> excluded
    expect(report.bookingCount).toBe(1);
    expect(report.totalOutstanding).toBe(800);
    expect(report.bookings[0]).toEqual(
      expect.objectContaining({ referenceNumber: 'R1', totalPrice: 1100, paid: 300, balance: 800 }),
    );
    expect(report.aging.within7Days).toBe(800);
  });
});

describe('ReportsService money figures', () => {
  function makeService(rows: (sql: string) => any[]) {
    const dataSource: any = { query: jest.fn(async (sql: string) => rows(sql)) };
    return new ReportsService(dataSource, { get: jest.fn(), set: jest.fn() } as any);
  }

  it('revenue report counts payments only and says so, even when bookings exist', async () => {
    const service = makeService((sql) => {
      if (sql.includes('total_booking_value')) return [{ total_booking_value: '9000', booking_count: '4' }];
      if (sql.includes('total_revenue')) return [{ total_revenue: '0', payment_count: '0' }];
      return [];
    });

    const report = await service.revenueReport('prop-1', '2026-03-01', '2026-03-31');

    expect(report.overall).toMatchObject({
      totalRevenue: 0,
      basis: 'payments_received',
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      bookedValueOfArrivals: 9000,
      arrivalsCount: 4,
    });
    expect(report.periods).toEqual([]);
  });

  it('KPI average booking value is the mean booking price of non-cancelled bookings made in the period', async () => {
    const service = makeService(() => [
      { total_nights: '100', nights_sold: '50', total_revenue: '0', total_bookings: '4', avg_booking_value: '1234.567' },
    ]);

    const kpi: any = await service.kpiReport('prop-1', '2026-03-01', '2026-03-31');

    expect(kpi.avgBookingValue).toBe(1234.57);
    expect(kpi.totalBookings).toBe(4);
    expect(kpi.revenueBasis).toBe('payments_received');
  });
});
