import { SetMetadata } from '@nestjs/common';
import { LimitKey } from '../plans';

export const PLAN_LIMIT_KEY = 'planLimit';

/**
 * Marks a create route as subject to a plan limit. The global PlanLimitGuard
 * reads this metadata and blocks the request (403) when the billing account is
 * already at its plan's limit for `key`.
 */
export const PlanLimit = (key: LimitKey) => SetMetadata(PLAN_LIMIT_KEY, key);
