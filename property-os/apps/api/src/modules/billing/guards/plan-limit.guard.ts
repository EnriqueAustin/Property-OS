import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PLAN_LIMIT_KEY } from '../decorators/plan-limit.decorator';
import { LimitKey, getPlan } from '../plans';
import { PlanLimitsService } from '../plan-limits.service';
import { BillingService } from '../billing.service';
import { extractUserId } from '../utils/extract-user';

/**
 * Global guard that enforces per-plan creation limits on routes annotated with
 * `@PlanLimit(key)`. It is a no-op on every other route.
 */
@Injectable()
export class PlanLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly planLimits: PlanLimitsService,
    private readonly billing: BillingService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<LimitKey>(PLAN_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!key) return true;

    const req = context.switchToHttp().getRequest();

    // The billing account is the OWNER of the property being written to. For a
    // top-level create (a new property) there is no propertyId yet, so the
    // acting user is the owner-to-be.
    const propertyId: string | undefined = req.params?.propertyId;
    let ownerId: string | undefined;
    if (propertyId) {
      ownerId = (await this.planLimits.getOwnerUserId(propertyId)) ?? undefined;
    } else {
      ownerId = extractUserId(req);
    }

    // Without an owner we cannot meaningfully enforce a limit; let the other
    // guards (auth / property) decide the request.
    if (!ownerId) return true;

    // Make sure a brand-new account has a (trial) subscription before counting.
    await this.billing.ensureSubscription(ownerId);

    const check = await this.planLimits.canCreate(ownerId, key);
    if (!check.allowed) {
      const plan = await this.planLimits.getPlanForUser(ownerId);
      throw new ForbiddenException(
        `You have reached your ${getPlan(plan.code).name} plan limit of ` +
          `${check.limit} ${key}. Upgrade your plan in Billing to add more.`,
      );
    }
    return true;
  }
}
