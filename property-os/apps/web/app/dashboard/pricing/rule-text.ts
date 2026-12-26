export interface RoomTypeLite {
  id: string;
  name: string;
}

export interface PricingRule {
  id: string;
  name: string;
  rule_type: string;
  modifier_percent: number;
  room_type_id: string | null;
  room_type?: RoomTypeLite | null;
  days_before_checkin: number | null;
  min_nights: number | null;
  occupancy_threshold_percent: number | null;
  priority: number;
  is_active: boolean;
}

export const RULE_TYPES: Record<string, string> = {
  weekend: 'Weekend nights',
  weekday: 'Weeknights',
  length_of_stay: 'Long stays',
  early_bird: 'Booked well ahead',
  last_minute: 'Booked at the last minute',
  occupancy: 'Busy nights',
};

export function effectText(percent: number): string {
  const n = Number(percent);
  if (n === 0) return 'no change';
  return n > 0 ? `${n}% more` : `${Math.abs(n)}% off`;
}

interface RuleShape {
  rule_type: string;
  modifier_percent: number;
  days_before_checkin?: number | null;
  min_nights?: number | null;
  occupancy_threshold_percent?: number | null;
}

function condition(r: RuleShape): string {
  switch (r.rule_type) {
    case 'weekend':
      return 'Friday, Saturday and Sunday nights';
    case 'weekday':
      return 'Monday to Thursday nights';
    case 'length_of_stay':
      return `Stays of ${r.min_nights ?? '?'} nights or more`;
    case 'early_bird':
      return `Booked ${r.days_before_checkin ?? '?'} days or more before arrival`;
    case 'last_minute':
      return r.days_before_checkin === 0 ? 'Booked on the day of arrival' : `Booked ${r.days_before_checkin ?? '?'} days or fewer before arrival`;
    case 'occupancy':
      return `Nights when ${r.occupancy_threshold_percent ?? '?'}% or more of the rooms are booked`;
    default:
      return r.rule_type;
  }
}

/** "Stays of 7 nights or more: 15% off" */
export function ruleSentence(r: RuleShape): string {
  return `${condition(r)}: ${effectText(r.modifier_percent)}`;
}
