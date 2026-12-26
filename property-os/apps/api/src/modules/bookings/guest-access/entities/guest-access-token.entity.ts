import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * A single-use magic-link token that grants a guest a short-lived session to
 * manage their own booking (audit S4). The raw token is emailed to the guest;
 * only its SHA-256 hash is persisted here.
 */
@Entity('guest_access_tokens')
@Index('idx_guest_access_token_hash', ['token_hash'])
@Index('idx_guest_access_token_booking', ['booking_id'])
export class GuestAccessToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  booking_id: string;

  @Column({ type: 'uuid' })
  property_id: string;

  @Column({ type: 'varchar', length: 64 })
  token_hash: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'timestamp with time zone' })
  expires_at: Date;

  @Column({ type: 'timestamp with time zone', nullable: true })
  used_at: Date | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;
}
