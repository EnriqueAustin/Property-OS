'use client';

import type { ReactNode } from 'react';
import { Users } from 'lucide-react';
import { Button } from '../../components/ui';
import { formatCurrency } from '../../lib/format';
import { PhotoStrip } from './photo-strip';
import { cancellationLabel, cancellationTone, plural, planTotal } from './pricing';
import type { RatePlan } from './types';

interface RoomCardProps {
  name: string;
  subtitle?: string;
  description?: string;
  floor?: string | null;
  photos: string[];
  maxOccupancy: number;
  amenities: string[];
  nightlyRate: number;
  totalPrice: number;
  nights: number;
  currency: string;
  plans: RatePlan[];
  onChoose: (plan: RatePlan | null) => void;
  children?: ReactNode;
}

function PlanInclusions({ plan }: { plan: RatePlan }) {
  const included = [plan.includesBreakfast && 'Breakfast', plan.includesParking && 'Parking', plan.includesWifi && 'Wi-Fi'].filter(Boolean);
  return (
    <span className="mt-1 block text-sm text-muted">
      {included.length > 0 && <>{included.join(', ')} included. </>}
      <span className={cancellationTone(plan.cancellationPolicy)}>{cancellationLabel(plan.cancellationPolicy)}</span>
    </span>
  );
}

export function RoomCard({ name, subtitle, description, floor, photos, maxOccupancy, amenities, nightlyRate, totalPrice, nights, currency, plans, onChoose, children }: RoomCardProps) {
  const chooseRate = plans.length > 1;
  const single = plans.length === 1 ? plans[0]! : null;

  return (
    <article className="overflow-hidden rounded-lg border border-border bg-surface">
      <PhotoStrip photos={photos} label={name} />
      <div className="space-y-4 p-4">
        <div>
          <h3 className="text-lg font-semibold">{name}</h3>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
          {description && <p className="mt-2 text-sm text-muted">{description}</p>}
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <Users size={14} aria-hidden /> Up to {maxOccupancy} guests{floor ? `, floor ${floor}` : ''}
          </p>
          {amenities.length > 0 && <p className="mt-1 text-sm text-muted">{amenities.join(', ')}</p>}
        </div>

        <div>
          <p className="text-xl font-semibold tabular">
            {formatCurrency(totalPrice, currency)} <span className="text-sm font-normal text-muted">for {plural(nights, 'night')}</span>
          </p>
          <p className="text-sm text-muted tabular">{formatCurrency(nightlyRate, currency)} a night</p>
          {single && (
            <p className={`mt-1 text-sm ${cancellationTone(single.cancellationPolicy)}`}>{cancellationLabel(single.cancellationPolicy)}</p>
          )}
        </div>

        {chooseRate ? (
          <div>
            <p className="mb-2 text-sm font-medium">Choose a rate to book this room</p>
            <ul className="space-y-2">
              {plans.map((plan) => (
                <li key={plan.id}>
                  <button
                    type="button"
                    onClick={() => onChoose(plan)}
                    className="flex min-h-11 w-full items-start justify-between gap-3 rounded-md border border-control bg-surface px-3 py-2.5 text-left hover:bg-primary-soft"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{plan.name}</span>
                      <PlanInclusions plan={plan} />
                    </span>
                    <span className="shrink-0 font-semibold tabular">{formatCurrency(planTotal(totalPrice, plan), currency)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Button className="w-full" onClick={() => onChoose(single)}>
            Choose this room
          </Button>
        )}
        {children}
      </div>
    </article>
  );
}
