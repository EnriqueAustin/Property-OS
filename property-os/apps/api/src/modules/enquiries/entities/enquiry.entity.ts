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

export enum EnquiryChannel {
  WEBSITE = 'website',
  WHATSAPP = 'whatsapp',
  EMAIL = 'email',
  PHONE = 'phone',
  WALK_IN = 'walk_in',
  OTHER = 'other',
}

export enum EnquiryStatus {
  NEW = 'new',
  QUOTED = 'quoted',
  ACCEPTED = 'accepted',
  BOOKED = 'booked',
  LOST = 'lost',
}

@Entity('enquiries')
@Index('idx_enquiries_status', ['property_id', 'status', 'created_at'])
@Index('idx_enquiries_follow_up', ['property_id', 'follow_up_on'])
export class Enquiry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  property_id: string;

  @Column({ type: 'varchar', length: 200 })
  guest_name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 20 })
  channel: EnquiryChannel;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'date', nullable: true })
  check_in: string | null;

  @Column({ type: 'date', nullable: true })
  check_out: string | null;

  @Column({ type: 'int', default: 1 })
  guest_count: number;

  @Column({ type: 'uuid', nullable: true })
  room_type_id: string | null;

  @Column({ type: 'date', nullable: true })
  follow_up_on: string | null;

  @Column({ type: 'varchar', length: 20, default: EnquiryStatus.NEW })
  status: EnquiryStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lost_reason: string | null;

  /** Null when the guest sent it from the property's website. */
  @Column({ type: 'uuid', nullable: true })
  created_by: string | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone' })
  updated_at: Date;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property: Property;

  @ManyToOne(() => RoomType, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'room_type_id' })
  room_type: RoomType | null;
}
