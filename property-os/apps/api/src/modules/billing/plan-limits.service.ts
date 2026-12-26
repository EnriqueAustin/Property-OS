import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Subscription } from './entities/subscription.entity';
import { getPlan, LimitKey, Plan } from './plans';

export interface UsageReport {
  properties: number;
  rooms: number;
  staff: number;
  channels: number;
}

export interface LimitCheck {
  key: LimitKey;
  limit: number;
  usage: number;
  allowed: boolean;
}

/**
 * Computes per-account usage (across all properties the OWNER user owns) and
 * compares it to the limits of the account's current plan.
 */
@Injectable()
export class PlanLimitsService {
  constructor(
    @InjectRepository(Subscription)
    private readonly subsRepo: Repository<Subscription>,
    private readonly dataSource: DataSource,
  ) {}

  /** The OWNER user of a property is that property's billing account. */
  async getOwnerUserId(propertyId: string): Promise<string | null> {
    const rows = await this.dataSource.query(
      `SELECT user_id FROM property_users
       WHERE property_id = $1 AND role = 'owner' AND is_active = true
       ORDER BY created_at ASC
       LIMIT 1`,
      [propertyId],
    );
    return rows[0]?.user_id ?? null;
  }

  /** The plan effectively in force for the account (defaults to trial). */
  async getPlanForUser(userId: string): Promise<Plan> {
    const sub = await this.subsRepo.findOne({ where: { user_id: userId } });
    return getPlan(sub?.plan_code);
  }

  async getUsage(userId: string): Promise<UsageReport> {
    const propsRow = await this.dataSource.query(
      `SELECT COUNT(*)::int AS cnt FROM property_users
       WHERE user_id = $1 AND role = 'owner' AND is_active = true`,
      [userId],
    );
    const roomsRow = await this.dataSource.query(
      `SELECT COUNT(*)::int AS cnt
       FROM rooms r
       JOIN property_users pu ON pu.property_id = r.property_id
       WHERE pu.user_id = $1 AND pu.role = 'owner' AND pu.is_active = true`,
      [userId],
    );
    // Staff seats = distinct non-owner members active on any owned property.
    const staffRow = await this.dataSource.query(
      `SELECT COUNT(DISTINCT pu2.user_id)::int AS cnt
       FROM property_users pu2
       WHERE (pu2.is_active = true OR pu2.accepted_at IS NULL)
         AND pu2.user_id <> $1
         AND pu2.property_id IN (
           SELECT property_id FROM property_users
           WHERE user_id = $1 AND role = 'owner' AND is_active = true
         )`,
      [userId],
    );
    const channelsRow = await this.dataSource.query(
      `SELECT COUNT(*)::int AS cnt
       FROM channels c
       JOIN property_users pu ON pu.property_id = c.property_id
       WHERE pu.user_id = $1 AND pu.role = 'owner' AND pu.is_active = true`,
      [userId],
    );

    return {
      properties: propsRow[0]?.cnt ?? 0,
      rooms: roomsRow[0]?.cnt ?? 0,
      staff: staffRow[0]?.cnt ?? 0,
      channels: channelsRow[0]?.cnt ?? 0,
    };
  }

  async getLimitChecks(userId: string): Promise<LimitCheck[]> {
    const plan = await this.getPlanForUser(userId);
    const usage = await this.getUsage(userId);
    return (['properties', 'rooms', 'staff', 'channels'] as LimitKey[]).map(
      (key) => ({
        key,
        limit: plan.limits[key],
        usage: usage[key],
        allowed: usage[key] < plan.limits[key],
      }),
    );
  }

  /**
   * True when the account has room to create one more of `key`. Usage is
   * counted BEFORE creation, so `usage < limit` means the new row fits.
   */
  async canCreate(userId: string, key: LimitKey): Promise<LimitCheck> {
    const plan = await this.getPlanForUser(userId);
    const usage = await this.getUsage(userId);
    return {
      key,
      limit: plan.limits[key],
      usage: usage[key],
      allowed: usage[key] < plan.limits[key],
    };
  }
}
