import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import type { PlanCode, SubscriptionStatus } from '../plans';

/**
 * One subscription per billing account. The billing account is the OWNER user
 * (the user holding the OWNER role on their properties); limits are counted
 * across all properties that user owns.
 */
@Entity('subscriptions')
export class Subscription {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uniq_subscriptions_user', { unique: true })
  @Column({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'varchar', length: 30, default: 'trial' })
  plan_code: PlanCode;

  @Column({ type: 'varchar', length: 20, default: 'trialing' })
  status: SubscriptionStatus;

  @Column({ type: 'timestamp with time zone', nullable: true })
  trial_ends_at: Date | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  current_period_end: Date | null;

  @Column({ type: 'int', default: 0 })
  amount_cents: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  payfast_token: string | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone' })
  updated_at: Date;
}
