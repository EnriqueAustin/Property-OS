import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { IsNull, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { PropertyUser, PropertyUserRole } from './entities/property-user.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { Property } from './entities/property.entity';
import { InviteStaffDto, UpdateStaffRoleDto, UpdateStaffPermissionsDto } from './dto/staff.dto';
import { EmailProvider, maskEmail } from '../notifications/providers/email.provider';
import { escapeHtml, safeUrl } from '../notifications/templates/html-escape.util';
import { removeUnusedAccount } from './staff-account.util';
import {
  Permission,
  ALL_PERMISSIONS,
  DEFAULT_PERMISSIONS,
  PERMISSION_GROUPS,
  getRoleDefaultPermissions,
} from '../../common/permissions/permissions.enum';

const INVITE_TTL_MS = 72 * 60 * 60 * 1000; // 3 days

const USER_ROLES: Partial<Record<PropertyUserRole, UserRole>> = {
  [PropertyUserRole.OWNER]: UserRole.OWNER,
  [PropertyUserRole.MANAGER]: UserRole.MANAGER,
};

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @InjectRepository(PropertyUser)
    private puRepo: Repository<PropertyUser>,
    @InjectRepository(User)
    private usersRepo: Repository<User>,
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    private config: ConfigService,
    private emailProvider: EmailProvider,
  ) {}

  private sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  /** Only an owner may grant or assign the OWNER or MANAGER role. */
  private assertCanAssignRole(requester: PropertyUser, targetRole: PropertyUserRole) {
    if (
      (targetRole === PropertyUserRole.OWNER || targetRole === PropertyUserRole.MANAGER) &&
      requester.role !== PropertyUserRole.OWNER
    ) {
      throw new ForbiddenException('Only an owner can grant owner or manager roles');
    }
  }

  /**
   * Owners may grant anything; everyone else only what they hold themselves.
   * An empty list means the role's defaults, so those are checked instead.
   */
  private assertCanGrantPermissions(
    requester: PropertyUser,
    role: PropertyUserRole,
    permissions: Permission[] = [],
  ) {
    if (requester.role === PropertyUserRole.OWNER) return;
    const granted = permissions.length > 0 ? permissions : getRoleDefaultPermissions(role);
    const held = requester.getEffectivePermissions();
    if (granted.some((p) => !held.includes(p))) {
      throw new ForbiddenException('Cannot grant permissions you do not have');
    }
  }

  async listStaff(propertyId: string, requester: PropertyUser) {
    const members = await this.puRepo.find({
      where: { property_id: propertyId },
      relations: ['user'],
      order: { created_at: 'ASC' },
    });

    const hidden = await this.membersAlsoWorkingElsewhere(propertyId, requester.user_id);

    return members.map((m) =>
      m.accepted_at
        ? {
            id: m.id,
            user_id: m.user_id,
            role: m.role,
            permissions: m.getEffectivePermissions(),
            is_active: m.is_active,
            pending: false,
            created_at: m.created_at,
            first_name: m.user?.first_name,
            last_name: m.user?.last_name,
            email: m.user?.email,
            phone: hidden.has(m.user_id) ? null : m.user?.phone,
            last_login_at: hidden.has(m.user_id) ? null : m.user?.last_login_at,
          }
        : this.invitationView(m, m.user.email),
    );
  }

  /** Nothing here depends on whether the person already had an account. */
  private invitationView(m: PropertyUser, email: string) {
    return {
      id: m.id,
      user_id: null,
      role: m.role,
      permissions: m.getEffectivePermissions(),
      is_active: false,
      pending: true,
      created_at: m.created_at,
      invite_expires_at: m.invite_expires_at,
      first_name: m.invited_as?.first_name ?? '',
      last_name: m.invited_as?.last_name ?? '',
      email,
      phone: null,
      last_login_at: null,
    };
  }

  /** Members who also work for a property the requester has no access to. */
  private async membersAlsoWorkingElsewhere(
    propertyId: string,
    requesterId: string,
  ): Promise<Set<string>> {
    const rows: { user_id: string }[] = await this.puRepo.query(
      `SELECT DISTINCT here.user_id
         FROM property_users here
         JOIN property_users elsewhere
           ON elsewhere.user_id = here.user_id AND elsewhere.property_id <> here.property_id
          AND elsewhere.accepted_at IS NOT NULL
        WHERE here.property_id = $1
          AND here.user_id <> $2
          AND NOT EXISTS (
            SELECT 1 FROM property_users mine
             WHERE mine.user_id = $2 AND mine.is_active AND mine.property_id = elsewhere.property_id)`,
      [propertyId, requesterId],
    );
    return new Set(rows.map((r) => r.user_id));
  }

  async inviteStaff(propertyId: string, dto: InviteStaffDto, requester: PropertyUser) {
    this.assertCanAssignRole(requester, dto.role);
    this.assertCanGrantPermissions(requester, dto.role, dto.permissions);

    const email = dto.email.trim().toLowerCase();
    const user = await this.findOrCreateInvitee(email, dto);

    const existing = await this.puRepo.findOne({
      where: { property_id: propertyId, user_id: user.id },
    });
    if (existing) {
      throw new ConflictException(
        existing.accepted_at
          ? 'User is already a member of this property'
          : 'This person is already invited. Send the invitation again instead.',
      );
    }

    // Empty permissions = the role's defaults apply (resolved at read time).
    const pu = await this.puRepo.save(
      this.puRepo.create({
        property_id: propertyId,
        user_id: user.id,
        role: dto.role,
        permissions: dto.permissions ?? [],
        is_active: false,
        accepted_at: null,
        invited_as: {
          first_name: dto.first_name,
          last_name: dto.last_name,
          ...(dto.phone ? { phone: dto.phone } : {}),
        },
      }),
    );
    const emailSent = await this.sendInvite(pu, email);
    return { ...this.invitationView(pu, email), emailSent };
  }

  async resendInvite(propertyId: string, membershipId: string, requester: PropertyUser) {
    const pu = await this.puRepo.findOne({
      where: { id: membershipId, property_id: propertyId },
      relations: ['user'],
    });
    if (!pu) throw new NotFoundException('Staff member not found');
    this.assertCanAssignRole(requester, pu.role);
    this.assertCanGrantPermissions(requester, pu.role, pu.permissions);
    if (pu.accepted_at) {
      throw new ConflictException('This person has already accepted the invitation');
    }

    const emailSent = await this.sendInvite(pu, pu.user.email);
    return { ...this.invitationView(pu, pu.user.email), emailSent };
  }

  /** Two properties may invite the same new person at the same moment. */
  private async findOrCreateInvitee(email: string, dto: InviteStaffDto): Promise<User> {
    const found = await this.usersRepo.findOne({ where: { email } });
    if (found) return found;
    await this.usersRepo
      .createQueryBuilder()
      .insert()
      .values({
        email,
        first_name: dto.first_name,
        last_name: dto.last_name,
        role: USER_ROLES[dto.role] ?? UserRole.STAFF,
        is_active: true,
        email_verified: false,
      })
      .orIgnore()
      .execute();
    return this.usersRepo.findOneOrFail({ where: { email } });
  }

  async updateRole(
    propertyId: string,
    membershipId: string,
    dto: UpdateStaffRoleDto,
    requester: PropertyUser,
  ) {
    const pu = await this.puRepo.findOne({ where: { id: membershipId, property_id: propertyId } });
    if (!pu) throw new NotFoundException('Staff member not found');

    // Nobody can change their own role (prevents self-escalation).
    if (pu.user_id === requester.user_id) {
      throw new ForbiddenException('You cannot change your own role');
    }

    // Only an owner may change someone who is currently an owner or manager.
    if (
      (pu.role === PropertyUserRole.OWNER || pu.role === PropertyUserRole.MANAGER) &&
      requester.role !== PropertyUserRole.OWNER
    ) {
      throw new ForbiddenException('Only an owner can change an owner or manager role');
    }

    // Only an owner may promote someone to owner or manager.
    this.assertCanAssignRole(requester, dto.role);
    if (dto.permissions || pu.role !== dto.role) {
      this.assertCanGrantPermissions(requester, dto.role, dto.permissions);
    }

    if (dto.role !== PropertyUserRole.OWNER) {
      await this.assertNotLastOwner(pu, 'Cannot remove the last owner');
    }

    // A role change resets to the new role's defaults (empty = defaults)
    // unless explicit permissions are supplied.
    const roleChanged = pu.role !== dto.role;
    pu.role = dto.role;
    if (dto.permissions) {
      pu.permissions = dto.permissions;
    } else if (roleChanged) {
      pu.permissions = [];
    }
    await this.puRepo.save(pu);

    return {
      id: pu.id,
      role: pu.role,
      permissions: pu.getEffectivePermissions(),
      is_active: pu.is_active,
    };
  }

  async updatePermissions(
    propertyId: string,
    membershipId: string,
    dto: UpdateStaffPermissionsDto,
    requestingUser: PropertyUser,
  ) {
    const pu = await this.puRepo.findOne({ where: { id: membershipId, property_id: propertyId } });
    if (!pu) throw new NotFoundException('Staff member not found');

    if (pu.role === PropertyUserRole.OWNER) {
      throw new ForbiddenException('Owner permissions cannot be restricted');
    }

    if (pu.role === PropertyUserRole.MANAGER && requestingUser.role !== PropertyUserRole.OWNER) {
      throw new ForbiddenException("Only an owner can edit a manager's permissions");
    }

    if (
      requestingUser.role !== PropertyUserRole.OWNER &&
      requestingUser.role !== PropertyUserRole.MANAGER
    ) {
      throw new ForbiddenException('Only owners and managers can edit permissions');
    }

    this.assertCanGrantPermissions(requestingUser, pu.role, dto.permissions);

    const validPermissions = dto.permissions.filter((p) =>
      ALL_PERMISSIONS.includes(p),
    );
    pu.permissions = validPermissions;
    await this.puRepo.save(pu);

    return {
      id: pu.id,
      role: pu.role,
      permissions: pu.getEffectivePermissions(),
      is_active: pu.is_active,
    };
  }

  getPermissionSchema() {
    return {
      all_permissions: ALL_PERMISSIONS,
      groups: PERMISSION_GROUPS,
      defaults: DEFAULT_PERMISSIONS,
    };
  }

  async toggleActive(propertyId: string, membershipId: string, requester: PropertyUser) {
    const pu = await this.puRepo.findOne({ where: { id: membershipId, property_id: propertyId } });
    if (!pu) throw new NotFoundException('Staff member not found');

    if (
      (pu.role === PropertyUserRole.OWNER || pu.role === PropertyUserRole.MANAGER) &&
      requester.role !== PropertyUserRole.OWNER
    ) {
      throw new ForbiddenException('Only an owner can deactivate an owner or manager');
    }

    if (!pu.accepted_at) {
      throw new ConflictException('This person has not accepted the invitation yet');
    }
    await this.assertNotLastOwner(pu, 'Cannot deactivate the last active owner');

    pu.is_active = !pu.is_active;
    await this.puRepo.save(pu);
    return {
      id: pu.id,
      role: pu.role,
      permissions: pu.getEffectivePermissions(),
      is_active: pu.is_active,
    };
  }

  async removeStaff(propertyId: string, membershipId: string, requester: PropertyUser) {
    const pu = await this.puRepo.findOne({ where: { id: membershipId, property_id: propertyId } });
    if (!pu) throw new NotFoundException('Staff member not found');
    const userId = pu.user_id;

    if (
      (pu.role === PropertyUserRole.OWNER || pu.role === PropertyUserRole.MANAGER) &&
      requester.role !== PropertyUserRole.OWNER
    ) {
      throw new ForbiddenException('Only an owner can remove an owner or manager');
    }

    await this.assertNotLastOwner(pu, 'Cannot remove the last owner');

    await this.puRepo.remove(pu);
    await removeUnusedAccount(this.puRepo.manager, userId);
  }

  /** An owner who has not accepted, or is switched off, cannot run the property. */
  private async assertNotLastOwner(pu: PropertyUser, message: string) {
    if (pu.role !== PropertyUserRole.OWNER || !pu.is_active) return;
    const activeOwners = await this.puRepo.count({
      where: { property_id: pu.property_id, role: PropertyUserRole.OWNER, is_active: true },
    });
    if (activeOwners <= 1) throw new ForbiddenException(message);
  }

  /** Replaces any earlier link. Returns whether the email went out. */
  private async sendInvite(pu: PropertyUser, email: string): Promise<boolean> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const { affected } = await this.puRepo.update(
      { id: pu.id, accepted_at: IsNull() },
      { invite_token_hash: this.sha256(rawToken), invite_expires_at: expiresAt },
    );
    if (!affected) throw new ConflictException('This invitation has just been answered');
    pu.invite_expires_at = expiresAt;

    const property = await this.propertiesRepo.findOne({
      where: { id: pu.property_id },
      select: { id: true, name: true },
    });
    const propertyName = property?.name || 'a property';
    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    const link = `${frontendUrl.replace(/\/+$/, '')}/accept-invite?token=${rawToken}`;

    try {
      const result = await this.emailProvider.send({
        to: email,
        subject: `You've been invited to ${propertyName} on PropertyOS`,
        html: this.inviteEmail(pu.invited_as?.first_name ?? '', propertyName, link),
      });
      if (!result.success) {
        this.logger.warn(`Invite email to ${maskEmail(email)} not sent: ${result.error}`);
      }
      return result.success;
    } catch (err: any) {
      this.logger.error(`Invite email to ${maskEmail(email)} failed: ${err.message}`);
      return false;
    }
  }

  private inviteEmail(firstName: string, propertyName: string, link: string): string {
    return `
      <div style="font-family: Arial, sans-serif; color: #0f172a;">
        <h2 style="margin:0 0 16px;">You've been invited</h2>
        <p>Hi ${escapeHtml(firstName) || 'there'},</p>
        <p>You've been invited to join <strong>${escapeHtml(propertyName)}</strong> on PropertyOS. You only join if you accept. This link works once and expires in 3 days.</p>
        <p style="margin:24px 0;">
          <a href="${safeUrl(link)}" style="background:#2563eb;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">See the invitation</a>
        </p>
        <p style="color:#475569;font-size:13px;">If you weren't expecting this invitation, you can ignore this email.</p>
      </div>
    `;
  }
}
