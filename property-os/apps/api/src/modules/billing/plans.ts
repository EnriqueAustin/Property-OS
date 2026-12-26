/**
 * Subscription plans for the PropertyOS SaaS layer.
 *
 * Plans are defined in code (not the database) so they are the single source of
 * truth for pricing and per-account limits. Limits are counted across every
 * property the billing account (the OWNER user) owns.
 *
 * SHARED CONTRACT — other workers depend on these codes/limits, do not change
 * them without coordinating:
 *   - trial:        14 days, professional limits, R0
 *   - starter:      R299/mo   properties 1,  rooms 10,  staff 3,  channels 2
 *   - professional: R699/mo   properties 3,  rooms 40,  staff 10, channels 6
 *   - business:     R1499/mo  properties 10, rooms 200, staff 50, channels 20
 */

export type PlanCode = 'trial' | 'starter' | 'professional' | 'business';

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'suspended';

export type LimitKey = 'properties' | 'rooms' | 'staff' | 'channels';

export interface Plan {
  code: PlanCode;
  name: string;
  /** Monthly price in cents (ZAR). */
  amountCents: number;
  limits: Record<LimitKey, number>;
  /** Whether the plan is selectable on the public pricing / checkout page. */
  selectable: boolean;
}

/** Number of days a new account gets on trial. */
export const TRIAL_DAYS = 14;

/** Days a past_due account is given to settle before it is suspended. */
export const GRACE_DAYS = 7;

const PROFESSIONAL_LIMITS: Record<LimitKey, number> = {
  properties: 3,
  rooms: 40,
  staff: 10,
  channels: 6,
};

export const PLANS: Record<PlanCode, Plan> = {
  trial: {
    code: 'trial',
    name: 'Trial',
    amountCents: 0,
    // A trial gives the professional feature allowance for 14 days.
    limits: { ...PROFESSIONAL_LIMITS },
    selectable: false,
  },
  starter: {
    code: 'starter',
    name: 'Starter',
    amountCents: 29900,
    limits: { properties: 1, rooms: 10, staff: 3, channels: 2 },
    selectable: true,
  },
  professional: {
    code: 'professional',
    name: 'Professional',
    amountCents: 69900,
    limits: { ...PROFESSIONAL_LIMITS },
    selectable: true,
  },
  business: {
    code: 'business',
    name: 'Business',
    amountCents: 149900,
    limits: { properties: 10, rooms: 200, staff: 50, channels: 20 },
    selectable: true,
  },
};

/** All plans offered for purchase, in display order. */
export const SELECTABLE_PLANS: Plan[] = [
  PLANS.starter,
  PLANS.professional,
  PLANS.business,
];

export function getPlan(code: string | null | undefined): Plan {
  const plan = code ? PLANS[code as PlanCode] : undefined;
  return plan ?? PLANS.trial;
}

export function isSelectablePlan(code: string): code is PlanCode {
  const plan = PLANS[code as PlanCode];
  return !!plan && plan.selectable;
}
