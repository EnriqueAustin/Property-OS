import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';

interface ActorContext {
  adminUserId: string;
  ip?: string;
  userAgent?: string;
}

const IMPERSONATION_TTL = '15m';

@Injectable()
export class AdminService {
  // Cache whether W-C's `subscriptions` table exists so metrics/tenant
  // listings degrade gracefully while that worker's migration is pending.
  private subscriptionsTable: boolean | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  private async hasSubscriptions(): Promise<boolean> {
    if (this.subscriptionsTable !== null) return this.subscriptionsTable;
    const rows = await this.dataSource.query(
      `SELECT to_regclass('public.subscriptions') IS NOT NULL AS present`,
    );
    this.subscriptionsTable = Boolean(rows?.[0]?.present);
    return this.subscriptionsTable;
  }

  // --- Tenants ---------------------------------------------------------------

  async listTenants(query: { page?: number; limit?: number; search?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const offset = (page - 1) * limit;
    const hasSubs = await this.hasSubscriptions();

    const params: any[] = [];
    let where = `pu.role = 'owner'`;
    if (query.search && query.search.trim()) {
      params.push(`%${query.search.trim()}%`);
      const q = `$${params.length}`;
      where += ` AND (
        u.email ILIKE ${q}
        OR u.first_name ILIKE ${q}
        OR u.last_name ILIKE ${q}
        OR EXISTS (
          SELECT 1 FROM property_users pu2
          JOIN properties p2 ON p2.id = pu2.property_id
          WHERE pu2.user_id = u.id AND p2.name ILIKE ${q}
        )
      )`;
    }

    const subSelect = hasSubs ? 's.plan_code AS plan_code, s.status AS subscription_status' : `NULL AS plan_code, NULL AS subscription_status`;
    const subJoin = hasSubs
      ? `LEFT JOIN LATERAL (
           SELECT plan_code, status FROM subscriptions s2
           WHERE s2.user_id = u.id ORDER BY s2.created_at DESC LIMIT 1
         ) s ON true`
      : '';

    const limitParam = `$${params.length + 1}`;
    const offsetParam = `$${params.length + 2}`;

    const rows = await this.dataSource.query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.created_at,
              u.last_login_at, u.suspended_at,
              COUNT(DISTINCT p.id) AS properties_count,
              COUNT(DISTINCT r.id) AS rooms_count,
              ${subSelect}
       FROM users u
       JOIN property_users pu ON pu.user_id = u.id AND pu.role = 'owner' AND pu.accepted_at IS NOT NULL
       LEFT JOIN properties p ON p.id = pu.property_id
       LEFT JOIN rooms r ON r.property_id = p.id
       ${subJoin}
       WHERE ${where}
       GROUP BY u.id ${hasSubs ? ', s.plan_code, s.status' : ''}
       ORDER BY u.created_at DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      [...params, limit, offset],
    );

    const countRows = await this.dataSource.query(
      `SELECT COUNT(DISTINCT u.id) AS total
       FROM users u
       JOIN property_users pu ON pu.user_id = u.id AND pu.role = 'owner' AND pu.accepted_at IS NOT NULL
       WHERE ${where}`,
      params,
    );
    const total = Number(countRows?.[0]?.total) || 0;

    return {
      data: rows.map((r: any) => this.mapTenantRow(r)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private mapTenantRow(r: any) {
    return {
      id: r.id,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      createdAt: r.created_at,
      lastLoginAt: r.last_login_at ?? null,
      suspendedAt: r.suspended_at ?? null,
      propertiesCount: Number(r.properties_count) || 0,
      roomsCount: Number(r.rooms_count) || 0,
      plan: r.plan_code ?? null,
      status: r.subscription_status ?? null,
    };
  }

  async getTenant(userId: string) {
    const hasSubs = await this.hasSubscriptions();
    const userRows = await this.dataSource.query(
      `SELECT id, email, first_name, last_name, phone, created_at,
              last_login_at, suspended_at, platform_role
       FROM users WHERE id = $1`,
      [userId],
    );
    const user = userRows?.[0];
    if (!user) throw new NotFoundException('Tenant not found');

    const properties = await this.dataSource.query(
      `SELECT p.id, p.name, p.city, p.is_active, p.created_at,
              COUNT(DISTINCT r.id) AS rooms_count,
              COUNT(DISTINCT b.id) AS bookings_count
       FROM property_users pu
       JOIN properties p ON p.id = pu.property_id
       LEFT JOIN rooms r ON r.property_id = p.id
       LEFT JOIN bookings b ON b.property_id = p.id
       WHERE pu.user_id = $1 AND pu.role = 'owner' AND pu.accepted_at IS NOT NULL
       GROUP BY p.id
       ORDER BY p.created_at ASC`,
      [userId],
    );

    let subscription: any = null;
    if (hasSubs) {
      const subRows = await this.dataSource.query(
        `SELECT plan_code, status, trial_ends_at, current_period_end, amount_cents, created_at
         FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId],
      );
      subscription = subRows?.[0] ?? null;
    }

    return {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone ?? null,
      createdAt: user.created_at,
      lastLoginAt: user.last_login_at ?? null,
      suspendedAt: user.suspended_at ?? null,
      platformRole: user.platform_role ?? null,
      properties: properties.map((p: any) => ({
        id: p.id,
        name: p.name,
        city: p.city,
        isActive: p.is_active,
        createdAt: p.created_at,
        roomsCount: Number(p.rooms_count) || 0,
        bookingsCount: Number(p.bookings_count) || 0,
      })),
      subscription: subscription
        ? {
            plan: subscription.plan_code,
            status: subscription.status,
            trialEndsAt: subscription.trial_ends_at,
            currentPeriodEnd: subscription.current_period_end,
            amountCents: Number(subscription.amount_cents) || 0,
            createdAt: subscription.created_at,
          }
        : null,
    };
  }

  // --- Suspend / unsuspend ---------------------------------------------------

  async suspendTenant(userId: string, reason: string, actor: ActorContext) {
    await this.ensureTenantExists(userId);
    const affected = await this.setSuspension(userId, new Date());

    await this.audit.log({
      userId: actor.adminUserId,
      action: 'tenant.suspend',
      entityType: 'tenant',
      entityId: userId,
      newValues: { reason, affectedUsers: affected },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    return { suspended: true, affectedUsers: affected };
  }

  async unsuspendTenant(userId: string, reason: string, actor: ActorContext) {
    await this.ensureTenantExists(userId);
    const affected = await this.setSuspension(userId, null);

    await this.audit.log({
      userId: actor.adminUserId,
      action: 'tenant.unsuspend',
      entityType: 'tenant',
      entityId: userId,
      newValues: { reason, affectedUsers: affected },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    return { suspended: false, affectedUsers: affected };
  }

  /**
   * Suspends (or clears suspension on) the owner and the non-owner staff that
   * belong to the properties this owner owns. Staff who also own or co-own
   * other tenants' properties are left untouched.
   */
  private async setSuspension(ownerId: string, value: Date | null): Promise<number> {
    const result = await this.dataSource.query(
      `UPDATE users SET suspended_at = $2
       WHERE id = $1
          OR id IN (
            SELECT DISTINCT pu.user_id
            FROM property_users pu
            WHERE pu.property_id IN (
              SELECT property_id FROM property_users
              WHERE user_id = $1 AND role = 'owner' AND accepted_at IS NOT NULL
            )
            AND pu.role <> 'owner'
            AND pu.accepted_at IS NOT NULL
            AND pu.user_id NOT IN (
              SELECT user_id FROM property_users WHERE role = 'owner' AND accepted_at IS NOT NULL AND user_id <> $1
            )
          )`,
      [ownerId, value],
    );
    // pg returns [rows, affectedCount] for UPDATE via query()
    return Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
  }

  private async ensureTenantExists(userId: string) {
    const rows = await this.dataSource.query(`SELECT id FROM users WHERE id = $1`, [userId]);
    if (!rows?.[0]) throw new NotFoundException('Tenant not found');
  }

  // --- Impersonation ---------------------------------------------------------

  async impersonate(targetUserId: string, reason: string, actor: ActorContext) {
    if (targetUserId === actor.adminUserId) {
      throw new BadRequestException('Cannot impersonate yourself');
    }

    const rows = await this.dataSource.query(
      `SELECT id, email, role, platform_role FROM users WHERE id = $1`,
      [targetUserId],
    );
    const target = rows?.[0];
    if (!target) throw new NotFoundException('Tenant not found');

    if (target.platform_role === 'super_admin') {
      throw new ForbiddenException('Cannot impersonate another platform administrator');
    }

    const accessToken = this.jwtService.sign(
      {
        email: target.email,
        sub: target.id,
        role: target.role,
        impersonated_by: actor.adminUserId,
      },
      {
        secret: this.config.get<string>('JWT_SECRET') ?? 'dev-secret',
        expiresIn: IMPERSONATION_TTL,
      },
    );

    await this.audit.log({
      userId: actor.adminUserId,
      action: 'tenant.impersonate',
      entityType: 'tenant',
      entityId: targetUserId,
      newValues: { reason, targetEmail: target.email },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    return {
      accessToken,
      expiresIn: 900,
      impersonating: { id: target.id, email: target.email },
    };
  }

  // --- Metrics ---------------------------------------------------------------

  async metrics() {
    const hasSubs = await this.hasSubscriptions();

    let mrrCents = 0;
    let byStatus: Record<string, number> = {};
    let trialsEndingSoon = 0;
    let churn30d = 0;

    if (hasSubs) {
      const mrrRows = await this.dataSource.query(
        `SELECT COALESCE(SUM(amount_cents), 0) AS mrr
         FROM subscriptions WHERE status = 'active'`,
      );
      mrrCents = Number(mrrRows?.[0]?.mrr) || 0;

      const statusRows = await this.dataSource.query(
        `SELECT status, COUNT(*) AS count FROM subscriptions GROUP BY status`,
      );
      byStatus = Object.fromEntries(
        statusRows.map((r: any) => [r.status, Number(r.count) || 0]),
      );

      const trialRows = await this.dataSource.query(
        `SELECT COUNT(*) AS count FROM subscriptions
         WHERE status = 'trialing'
           AND trial_ends_at IS NOT NULL
           AND trial_ends_at BETWEEN now() AND now() + INTERVAL '7 days'`,
      );
      trialsEndingSoon = Number(trialRows?.[0]?.count) || 0;

      // No cancelled_at column in the contract; use the period end as the
      // effective churn date.
      const churnRows = await this.dataSource.query(
        `SELECT COUNT(*) AS count FROM subscriptions
         WHERE status = 'cancelled'
           AND current_period_end IS NOT NULL
           AND current_period_end >= now() - INTERVAL '30 days'`,
      );
      churn30d = Number(churnRows?.[0]?.count) || 0;
    }

    const signupRows = await this.dataSource.query(
      `SELECT date_trunc('week', u.created_at) AS week, COUNT(DISTINCT u.id) AS count
       FROM users u
       JOIN property_users pu ON pu.user_id = u.id AND pu.role = 'owner' AND pu.accepted_at IS NOT NULL
       WHERE u.created_at >= date_trunc('week', now()) - INTERVAL '11 weeks'
       GROUP BY week
       ORDER BY week ASC`,
    );
    const newTenantsPerWeek = signupRows.map((r: any) => ({
      week: r.week,
      count: Number(r.count) || 0,
    }));

    const totalsRows = await this.dataSource.query(
      `SELECT
         (SELECT COUNT(*) FROM properties) AS properties,
         (SELECT COUNT(*) FROM rooms) AS rooms,
         (SELECT COUNT(*) FROM bookings) AS bookings`,
    );
    const totals = totalsRows?.[0] ?? {};

    return {
      mrrCents,
      mrr: mrrCents / 100,
      subscriptionsByStatus: byStatus,
      trialsEndingIn7Days: trialsEndingSoon,
      churnLast30Days: churn30d,
      newTenantsPerWeek,
      totals: {
        properties: Number(totals.properties) || 0,
        rooms: Number(totals.rooms) || 0,
        bookings: Number(totals.bookings) || 0,
      },
    };
  }
}
