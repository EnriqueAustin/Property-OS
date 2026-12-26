import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Property } from '../../properties/entities/property.entity';
import { RoomType } from '../../inventory/entities/room-type.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { EncryptedColumnTransformer } from '../../payments/utils/encrypted-column.transformer';
import { Enquiry } from './enquiry.entity';

export enum QuoteStatus {
  SENT = 'sent',
  ACCEPTED = 'accepted',
  /** A newer quote replaced this one. */
  REPLACED = 'replaced',
  /** The property cancelled the booking this quote produced. */
  WITHDRAWN = 'withdrawn',
}

@Entity('enquiry_quotes')
@Index('uniq_enquiry_quotes_token', ['token_hash'], { unique: true })
@Index('idx_enquiry_quotes_enquiry', ['enquiry_id', 'created_at'])
@Index('idx_enquiry_quotes_booking', ['booking_id'])
export class EnquiryQuote {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  property_id: string;

  @Column({ type: 'uuid' })
  enquiry_id: string;

  @Column({ type: 'uuid' })
  room_type_id: string;

  @Column({ type: 'uuid', nullable: true })
  rate_plan_id: string | null;

  @Column({ type: 'date' })
  check_in: string;

  @Column({ type: 'date' })
  check_out: string;

  @Column({ type: 'int' })
  nights: number;

  @Column({ type: 'int' })
  guest_count: number;

  @Column({ type: 'varchar', length: 3, default: 'ZAR' })
  currency: string;

  /** What the pricing engine gave when the quote was sent. */
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  suggested_total: number;

  /** What the guest pays. Never recalculated after sending. */
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  deposit_amount: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Cancellation terms as they stood when the quote was sent. */
  @Column({ type: 'text', nullable: true })
  terms: string | null;

  @Column({ type: 'varchar', length: 20, default: QuoteStatus.SENT })
  status: QuoteStatus;

  @Column({ type: 'timestamp with time zone' })
  expires_at: Date;

  @Column({ type: 'varchar', length: 64, select: false })
  token_hash: string;

  // Decrypting is slow by design, so it is only selected when staff need the link.
  @Column({
    type: 'text',
    select: false,
    transformer: EncryptedColumnTransformer,
  })
  token_encrypted: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  emailed_to: string | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  accepted_at: Date | null;

  /** Kept after a hold runs out, so a late payment can still find its enquiry. */
  @Column({ type: 'uuid', nullable: true })
  booking_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  created_by: string | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone' })
  updated_at: Date;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property: Property;

  @ManyToOne(() => Enquiry, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'enquiry_id' })
  enquiry: Enquiry;

  @ManyToOne(() => RoomType, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'room_type_id' })
  room_type: RoomType;

  @ManyToOne(() => Booking, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'booking_id' })
  booking: Booking | null;
}
