export interface PlanInfo {
  name: string;
  price: number;
  plan: 'starter' | 'professional' | 'business';
  tagline: string;
  limits: string[];
}

export const PLANS: PlanInfo[] = [
  {
    name: 'Starter',
    price: 299,
    plan: 'starter',
    tagline: 'For a single small guesthouse or B&B getting started with direct bookings.',
    limits: ['1 property', 'Up to 10 rooms', '3 staff seats', '2 channel connections'],
  },
  {
    name: 'Professional',
    price: 699,
    plan: 'professional',
    tagline: 'For growing properties that want more rooms, staff and channels.',
    limits: ['3 properties', 'Up to 40 rooms', '10 staff seats', '6 channel connections'],
  },
  {
    name: 'Business',
    price: 1499,
    plan: 'business',
    tagline: 'For groups and lodges running multiple properties at scale.',
    limits: ['10 properties', 'Up to 200 rooms', '50 staff seats', '20 channel connections'],
  },
];
