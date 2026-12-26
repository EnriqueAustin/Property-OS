import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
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

@Entity('property_users')
@Unique('uniq_property_user', ['property_id', 'user_id'])
@Index('idx_property_users_property', ['property_id'])
@Index('idx_property_users_user', ['user_id'])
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
