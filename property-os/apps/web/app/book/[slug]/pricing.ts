import type { Availability, Choice, Extra, Promo, PropertyInfo, RatePlan } from './types';

export const guestCount = (adults: number, children: number) => adults + children;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function planTotal(roomTotal: number, plan: RatePlan | null): number {
  return plan ? round2(roomTotal * (1 + plan.priceModifierPercent / 100)) : roomTotal;
}

export function extraPrice(extra: Extra, nights: number, guests: number): number {
  switch (extra.pricing_type) {
    case 'per_night':
      return extra.price * nights;
    case 'per_guest':
      return extra.price * guests;
    case 'per_guest_per_night':
      return extra.price * guests * nights;
    default:
      return extra.price;
  }
}

export function extraUnitLabel(extra: Extra): string {
  switch (extra.pricing_type) {
    case 'per_night':
      return 'a night';
    case 'per_guest':
      return 'a guest';
    case 'per_guest_per_night':
      return 'a guest, a night';
    default:
      return '';
  }
}

export interface Totals {
  room: number;
  planChange: number;
  extras: number;
  discount: number;
  levy: number;
  total: number;
  deposit: number;
  balance: number;
}

interface TotalsInput {
  choice: Choice;
  extras: Extra[];
  nights: number;
  guests: number;
  promo: Promo;
  property: PropertyInfo;
  levy: Availability['levy'];
}

export function computeTotals({ choice, extras, nights, guests, promo, property, levy }: TotalsInput): Totals {
  const room = choice.room.totalPrice;
  const withPlan = planTotal(room, choice.plan);
  const extrasTotal = extras.reduce((sum, e) => sum + extraPrice(e, nights, guests), 0);

  let discount = 0;
  if (promo.valid && promo.discount) {
    discount = promo.discount.type === 'percentage' ? round2((withPlan * promo.discount.value) / 100) : Math.min(promo.discount.value, withPlan);
  }
  const stay = round2(withPlan + extrasTotal - discount);
  const levyAmount = levy ? round2(levy.fixed + (stay * levy.percent) / 100) : 0;
  const total = round2(stay + levyAmount);
  const deposit = property.depositRequired ? round2((stay * property.depositPercentage) / 100) : 0;
  return { room, planChange: withPlan - room, extras: extrasTotal, discount, levy: levyAmount, total, deposit, balance: round2(total - deposit) };
}

export function cancellationLabel(policy: string): string {
  switch (policy) {
    case 'flexible':
      return 'Free cancellation';
    case 'moderate':
      return 'Free cancellation, with limits';
    case 'strict':
      return 'Strict cancellation';
    case 'non_refundable':
      return 'Non-refundable';
    default:
      return policy;
  }
}

export function cancellationTone(policy: string): string {
  switch (policy) {
    case 'flexible':
      return 'text-positive';
    case 'moderate':
      return 'text-attention-ink';
    case 'strict':
    case 'non_refundable':
      return 'text-critical';
    default:
      return 'text-muted';
  }
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}
