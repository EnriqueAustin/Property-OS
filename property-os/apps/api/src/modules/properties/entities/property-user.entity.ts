import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
  Check,
} from 'typeorm';
import { Property } from './property.entity';
import { User } from '../../users/entities/user.entity';
import {
  Permission,
  getRoleDefaultPermissions,
} from '../../../common/permissions/permissions.enum';

export enum PropertyUserRole {
  OWNER = 'owner',
  MANAGER = 'manager',
  STAFF = 'staff',
  HOUSEKEEPING = 'housekeeping',
}

/** What the inviter typed. Shown to them until the person accepts, then dropped. */
export interface InvitedAs {
  first_name: string;
  last_name: string;
  phone?: string;
}

@Entity('property_users')
@Unique('uniq_property_user', ['property_id', 'user_id'])
@Index('idx_property_users_property', ['property_id'])
@Index('idx_property_users_user', ['user_id'])
@Index('uniq_property_users_invite_token', ['invite_token_hash'], { unique: true })
@Check('chk_property_users_accepted', '"accepted_at" IS NOT NULL OR NOT "is_active"')
export class PropertyUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  property_id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'varchar', length: 20, default: PropertyUserRole.STAFF })
  role: PropertyUserRole;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  permissions: Permission[];

  @Column({ type: 'boolean', default: true })
  is_active: boolean;

  /** Null while an invitation is waiting for an answer; such a membership is never active. */
  @Column({ type: 'timestamp with time zone', nullable: true, default: () => 'now()' })
  accepted_at: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  invite_token_hash: string | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  invite_expires_at: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  invited_as: InvitedAs | null;

  @CreateDateColumn({ type: 'timestamp with time zone' })
  created_at: Date;

  @ManyToOne(() => Property, (p) => p.property_users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property: Property;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  /**
   * Effective permissions: the role's defaults when no explicit permissions
   * are stored, otherwise the explicit list (override). Owners always get all.
   */
  getEffectivePermissions(): Permission[] {
    if (this.role === PropertyUserRole.OWNER) {
      return getRoleDefaultPermissions(PropertyUserRole.OWNER);
    }
    if (Array.isArray(this.permissions) && this.permissions.length > 0) {
      return [...this.permissions];
    }
    return getRoleDefaultPermissions(this.role);
  }

  hasPermission(permission: Permission): boolean {
    if (this.role === PropertyUserRole.OWNER) return true;
    return this.getEffectivePermissions().includes(permission);
  }
}
