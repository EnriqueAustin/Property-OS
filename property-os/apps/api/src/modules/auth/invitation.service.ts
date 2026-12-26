import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { EntityManager, IsNull, Repository } from 'typeorm';
import { PropertyUser } from '../properties/entities/property-user.entity';
import { removeUnusedAccount } from '../properties/staff-account.util';
import { User } from '../users/entities/user.entity';
import { AuthService } from './auth.service';

const USED =
  'This invitation has already been used or replaced. Ask the property to send a new one.';
const EXPIRED =
  'This invitation has expired. Ask the property to send a new one.';

/** The invited person's side of a staff invitation; StaffService is the property's side. */
@Injectable()
export class InvitationService {
  constructor(
    @InjectRepository(PropertyUser)
    private readonly members: Repository<PropertyUser>,
    private readonly auth: AuthService,
  ) {}

  async describe(token: string) {
    const invite = await this.find(token);
    return {
      propertyName: invite.property.name,
      email: invite.user.email,
      role: invite.role,
      needsPassword: !this.canSignIn(invite.user),
    };
  }

  /** For someone without a sign-in yet: the emailed link is their proof, and they pick a password. */
  async acceptWithPassword(token: string, password: string) {
    const invite = await this.find(token);
    const { user, invited_as } = invite;
    if (this.canSignIn(user)) {
      throw new ConflictException(
        'You already have an account. Sign in to accept this invitation.',
      );
    }
    this.assertAccountUsable(user);

    const password_hash = await bcrypt.hash(password, 12);
    await this.members.manager.transaction(async (tx) => {
      await this.claim(tx, invite.id, token);
      const { affected } = await tx.update(
        User,
        { id: user.id, password_hash: IsNull(), google_id: IsNull() },
        { password_hash, email_verified: true, ...invited_as },
      );
      if (!affected) throw new ConflictException(USED);
    });
    const result = await this.auth.login({ ...user, ...invited_as });
    return { ...result, propertyId: invite.property_id };
  }

  async acceptAsUser(token: string, userId: string) {
    const invite = await this.find(token);
    if (invite.user_id !== userId) {
      throw new ForbiddenException(
        'This invitation was sent to a different email address. Sign in with that address to accept it.',
      );
    }
    await this.claim(this.members.manager, invite.id, token);
    return {
      propertyId: invite.property_id,
      propertyName: invite.property.name,
    };
  }

  async decline(token: string) {
    const invite = await this.find(token);
    const { affected } = await this.members.delete({
      id: invite.id,
      invite_token_hash: this.hash(token),
    });
    if (!affected) throw new NotFoundException(USED);
    await removeUnusedAccount(this.members.manager, invite.user_id);
    return { message: 'Invitation declined' };
  }

  private async find(token: string): Promise<PropertyUser> {
    const invite = await this.members.findOne({
      where: { invite_token_hash: this.hash(token), accepted_at: IsNull() },
      relations: ['user', 'property'],
    });
    if (!invite) throw new NotFoundException(USED);
    if (
      !invite.invite_expires_at ||
      invite.invite_expires_at.getTime() < Date.now()
    ) {
      throw new BadRequestException(EXPIRED);
    }
    return invite;
  }

  /** One conditional update, so a link can only ever be used once. */
  private async claim(
    manager: EntityManager,
    membershipId: string,
    token: string,
  ) {
    const { affected } = await manager
      .createQueryBuilder()
      .update(PropertyUser)
      .set({
        accepted_at: () => 'now()',
        is_active: true,
        invite_token_hash: null,
        invite_expires_at: null,
        invited_as: null,
      })
      .where('id = :id', { id: membershipId })
      .andWhere('invite_token_hash = :hash', { hash: this.hash(token) })
      .andWhere('invite_expires_at > now()')
      .execute();
    if (!affected) throw new NotFoundException(USED);
  }

  private canSignIn(user: User): boolean {
    return !!user.password_hash || !!user.google_id;
  }

  private assertAccountUsable(user: User) {
    if (user.suspended_at || !user.is_active)
      throw new ForbiddenException('Account suspended');
  }

  private hash(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
