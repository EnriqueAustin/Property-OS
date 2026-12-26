import { BadRequestException } from '@nestjs/common';
import { InventoryService } from '../inventory/inventory.service';

export interface YieldRestrictions {
  minStay: number | null;
  maxStay: number | null;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  stopSell: boolean;
}

export interface PropertyStayLimits {
  min_stay_nights?: number | null;
  max_stay_nights?: number | null;
}

/**
 * Single source of truth for stay restrictions. Both public search and every
 * booking create/modify path call this so they can never drift apart.
 * Returns a list of human-readable violations (empty = allowed).
 */
export function getStayRestrictionViolations(
  restrictions: YieldRestrictions,
  nights: number,
  property?: PropertyStayLimits | null,
): string[] {
  const v: string[] = [];
  if (restrictions.stopSell) v.push('This room type is not available for sale on the selected dates');
  if (restrictions.closedToArrival) v.push('Arrivals are closed on the selected check-in date');
  if (restrictions.closedToDeparture) v.push('Departures are closed on the selected check-out date');
  if (restrictions.minStay != null && nights < restrictions.minStay) {
    v.push(`Minimum stay for these dates is ${restrictions.minStay} nights`);
  }
  if (restrictions.maxStay != null && nights > restrictions.maxStay) {
    v.push(`Maximum stay for these dates is ${restrictions.maxStay} nights`);
  }
  const propMin = property?.min_stay_nights;
  const propMax = property?.max_stay_nights;
  if (propMin != null && propMin > 0 && nights < propMin) {
    v.push(`Minimum stay is ${propMin} nights`);
  }
  if (propMax != null && propMax > 0 && nights > propMax) {
    v.push(`Maximum stay is ${propMax} nights`);
  }
  return v;
}

/**
 * Loads rate-period restrictions for a stay. stop_sell is evaluated for every
 * night of the stay (not just the arrival night).
 */
export async function loadStayRestrictions(
  inventory: Pick<InventoryService, 'getYieldRestrictions'>,
  roomTypeId: string,
  propertyId: string,
  checkIn: string,
  checkOut: string,
  nightDates: string[] = [],
): Promise<YieldRestrictions> {
  const base = await inventory.getYieldRestrictions(roomTypeId, propertyId, checkIn, checkOut);
  const result: YieldRestrictions = { ...base };
  if (!result.stopSell) {
    for (const night of nightDates.slice(1)) {
      const r = await inventory.getYieldRestrictions(roomTypeId, propertyId, night, night);
      if (r.stopSell) {
        result.stopSell = true;
        break;
      }
    }
  }
  return result;
}

export async function assertStayAllowed(
  inventory: Pick<InventoryService, 'getYieldRestrictions'>,
  roomTypeId: string,
  propertyId: string,
  checkIn: string,
  checkOut: string,
  nights: number,
  nightDates: string[],
  property?: PropertyStayLimits | null,
): Promise<void> {
  const restrictions = await loadStayRestrictions(
    inventory, roomTypeId, propertyId, checkIn, checkOut, nightDates,
  );
  const violations = getStayRestrictionViolations(restrictions, nights, property);
  if (violations.length) {
    throw new BadRequestException({
      code: 'STAY_RESTRICTION',
      message: violations.join('. '),
      violations,
    });
  }
}
