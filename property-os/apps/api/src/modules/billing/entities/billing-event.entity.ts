import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * Append-only log of billing lifecycle events. Used for:
 *  - webhook idempotency (a PayFast ITN is processed once per pf_payment_id)
 *  - history / audit of checkouts, activations, cancellations and dunning
 */
@Entity('billing_events')
export class BillingEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_billing_events_subscription')
  @Column({ type: 'uuid' })
  subscription_id: string;

  @Column({ type: 'varchar', length: 50 })
  type: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  payload: Record<string, any>;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;
}
