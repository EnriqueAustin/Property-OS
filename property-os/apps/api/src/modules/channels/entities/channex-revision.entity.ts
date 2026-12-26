import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Unique,
} from 'typeorm';

export enum ChannexRevisionProcessing {
  PENDING = 'pending',
  PROCESSED = 'processed',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

/**
 * Idempotency ledger for Channex booking revisions. Every revision we see from
 * the feed or a webhook is recorded here keyed by its revision id, so replays
 * and overlapping webhook/polling deliveries are processed exactly once. We
 * also keep the Channex reservation id (`unique_id`) -> PropertyOS booking id
 * mapping so later modify/cancel revisions can find the local booking.
 */
@Entity('channex_revisions')
@Unique('uniq_channex_revision', ['revision_id'])
@Index('idx_channex_rev_booking', ['channex_booking_id'])
@Index('idx_channex_rev_property', ['property_id'])
export class ChannexRevision {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Channex monotonic revision id (unique per change). */
  @Column({ type: 'varchar', length: 255 })
  revision_id: string;

  /** Channex stable reservation id (`unique_id`), shared across revisions. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  channex_booking_id: string;

  @Column({ type: 'uuid' })
  property_id: string;

  @Column({ type: 'uuid', nullable: true })
  channel_id: string;

  /** PropertyOS booking this revision created or acted on. */
  @Column({ type: 'uuid', nullable: true })
  booking_id: string;

  @Column({ type: 'varchar', length: 20 })
  revision_status: string;

  @Column({ type: 'varchar', length: 20, default: ChannexRevisionProcessing.PENDING })
  processing_status: ChannexRevisionProcessing;

  @Column({ type: 'text', nullable: true })
  error_message: string;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone' })
  updated_at: Date;
}
