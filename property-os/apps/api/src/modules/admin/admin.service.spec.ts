import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let dataSource: { query: jest.Mock };
  let jwtService: { sign: jest.Mock };
  let config: { get: jest.Mock };
  let audit: { log: jest.Mock };

  beforeEach(() => {
    dataSource = { query: jest.fn() };
    jwtService = { sign: jest.fn(() => 'signed.jwt.token') };
    config = { get: jest.fn(() => 'test-secret') };
    audit = { log: jest.fn(() => Promise.resolve()) };
    service = new AdminService(
      dataSource as any,
      jwtService as any,
      config as any,
      audit as any,
    );
  });

  describe('impersonate', () => {
    const actor = { adminUserId: 'admin-1', ip: '1.2.3.4', userAgent: 'jest' };

    it('refuses to impersonate yourself', async () => {
      await expect(service.impersonate('admin-1', 'why', actor)).rejects.toThrow(
        BadRequestException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('throws when the target does not exist', async () => {
      dataSource.query.mockResolvedValueOnce([]); // user lookup
      await expect(service.impersonate('ghost', 'why', actor)).rejects.toThrow(NotFoundException);
    });

    it('refuses to impersonate another super_admin', async () => {
      dataSource.query.mockResolvedValueOnce([
        { id: 'target-1', email: 't@x.com', role: 'owner', platform_role: 'super_admin' },
      ]);
      await expect(service.impersonate('target-1', 'why', actor)).rejects.toThrow(
        ForbiddenException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('issues a 15-minute token with an impersonated_by claim and audits it', async () => {
      dataSource.query.mockResolvedValueOnce([
        { id: 'target-1', email: 't@x.com', role: 'owner', platform_role: null },
      ]);
      const result = await service.impersonate('target-1', 'support', actor);

      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'target-1',
          email: 't@x.com',
          impersonated_by: 'admin-1',
        }),
        expect.objectContaining({ expiresIn: '15m' }),
      );
      expect(result.accessToken).toBe('signed.jwt.token');
      expect(result.expiresIn).toBe(900);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.impersonate',
          entityId: 'target-1',
          userId: 'admin-1',
        }),
      );
    });
  });

  describe('metrics', () => {
    it('computes MRR, status counts, trials, churn and totals via SQL', async () => {
      dataSource.query.mockImplementation((sql: string) => {
        if (sql.includes('to_regclass')) return Promise.resolve([{ present: true }]);
        if (sql.includes("status = 'active'")) return Promise.resolve([{ mrr: '150000' }]);
        if (sql.includes('GROUP BY status'))
          return Promise.resolve([
            { status: 'active', count: '3' },
            { status: 'trialing', count: '2' },
          ]);
        if (sql.includes("status = 'trialing'")) return Promise.resolve([{ count: '2' }]);
        if (sql.includes("status = 'cancelled'")) return Promise.resolve([{ count: '1' }]);
        if (sql.includes("date_trunc('week'"))
          return Promise.resolve([{ week: '2026-10-06', count: '4' }]);
        if (sql.includes('FROM properties')) return Promise.resolve([{ properties: '5', rooms: '40', bookings: '120' }]);
        return Promise.resolve([]);
      });

      const m = await service.metrics();

      expect(m.mrrCents).toBe(150000);
      expect(m.mrr).toBe(1500);
      expect(m.subscriptionsByStatus).toEqual({ active: 3, trialing: 2 });
      expect(m.trialsEndingIn7Days).toBe(2);
      expect(m.churnLast30Days).toBe(1);
      expect(m.newTenantsPerWeek).toEqual([{ week: '2026-10-06', count: 4 }]);
      expect(m.totals).toEqual({ properties: 5, rooms: 40, bookings: 120 });
    });

    it('returns zeroed subscription metrics when the table is absent', async () => {
      dataSource.query.mockImplementation((sql: string) => {
        if (sql.includes('to_regclass')) return Promise.resolve([{ present: false }]);
        if (sql.includes("date_trunc('week'")) return Promise.resolve([]);
        if (sql.includes('FROM properties')) return Promise.resolve([{ properties: '0', rooms: '0', bookings: '0' }]);
        return Promise.resolve([]);
      });

      const m = await service.metrics();
      expect(m.mrrCents).toBe(0);
      expect(m.subscriptionsByStatus).toEqual({});
      expect(m.trialsEndingIn7Days).toBe(0);
      // Never queried the missing subscriptions table.
      expect(
        dataSource.query.mock.calls.some((c) => String(c[0]).includes('FROM subscriptions')),
      ).toBe(false);
    });
  });
});
