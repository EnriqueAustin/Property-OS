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
