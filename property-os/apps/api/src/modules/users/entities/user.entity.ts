import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

export enum UserRole {
  OWNER = 'owner',
  MANAGER = 'manager',
  STAFF = 'staff',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({ nullable: true })
  password_hash: string;

  @Column({ type: 'varchar', length: 255, nullable: true, unique: true })
  google_id: string;

  @Column()
  first_name: string;

  @Column()
  last_name: string;

  @Column({ nullable: true })
  phone: string;

  @Column({ nullable: true })
  avatar_url: string;

  @Column({ default: true })
  is_active: boolean;

  @Column({ default: false })
  email_verified: boolean;

  @Column({ type: 'enum', enum: UserRole, default: UserRole.STAFF })
  role: UserRole;

  @Column({ type: 'timestamp with time zone', nullable: true })
  last_login_at: Date;

  @Column({ type: 'varchar', length: 255, nullable: true })
  password_reset_token: string;

  @Column({ type: 'timestamp with time zone', nullable: true })
  password_reset_expires: Date;

  @Column({ type: 'varchar', length: 255, nullable: true })
  invite_token: string;

  @Column({ type: 'timestamp with time zone', nullable: true })
  invite_expires: Date;

  // Platform (SaaS) role for super-admin / back-office. Null for normal tenants.
  @Column({ type: 'varchar', length: 32, nullable: true })
  platform_role: string | null;

  // Set when a platform admin suspends the account; blocks all authentication.
  @Column({ type: 'timestamp with time zone', nullable: true })
  suspended_at: Date | null;

  // When the user accepted the Terms of Service (captured at registration).
  @Column({ type: 'timestamp with time zone', nullable: true })
  accepted_terms_at: Date | null;

  // Hashed email-verification token and its expiry.
  @Column({ type: 'varchar', length: 255, nullable: true })
  email_verification_token: string | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  email_verification_expires: Date | null;

  // TOTP 2FA: secret stored encrypted (crypto.util), enabled flag, hashed recovery codes.
  @Column({ type: 'text', nullable: true })
  two_factor_secret: string | null;

  @Column({ type: 'boolean', default: false })
  two_factor_enabled: boolean;

  @Column({ type: 'jsonb', nullable: true })
  two_factor_recovery_codes: string[] | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone' })
  updated_at: Date;
}
