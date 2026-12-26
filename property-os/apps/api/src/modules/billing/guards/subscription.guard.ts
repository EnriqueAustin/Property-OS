import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Subscription } from './../entities/subscription.entity';
import { PlanLimitsService } from '../plan-limits.service';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Global guard that blocks write requests on property-scoped routes when the
 * owning account's subscription is suspended, returning 402 Payment Required.
 *
 * - GET (and other read) requests are always allowed.
 * - Routes that are not property-scoped (no `:propertyId` param) — including
 *   billing, auth and public routes — are always allowed.
 * - Enforcement keys off the property's OWNER subscription, so it does not
 *   depend on the acting user or on guard execution order.
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    @InjectRepository(Subscription)
    private readonly subsRepo: Repository<Subscription>,
    private readonly planLimits: PlanLimitsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();

    if (!WRITE_METHODS.has(req.method)) return true;

    const propertyId: string | undefined = req.params?.propertyId;
    if (!propertyId) return true;

    const ownerId = await this.planLimits.getOwnerUserId(propertyId);
    if (!ownerId) return true;

    const sub = await this.subsRepo.findOne({ where: { user_id: ownerId } });
    if (sub && sub.status === 'suspended') {
      throw new HttpException(
        'This account is suspended due to an unpaid subscription. ' +
          'Please update your billing details to restore access.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return true;
  }
}
