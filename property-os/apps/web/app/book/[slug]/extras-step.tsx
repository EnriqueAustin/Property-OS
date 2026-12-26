'use client';

import { Check } from 'lucide-react';
import { Button, Panel, cx } from '../../components/ui';
import { formatCurrency } from '../../lib/format';
import { extraPrice, extraUnitLabel } from './pricing';
import type { Extra } from './types';

interface ExtrasStepProps {
  extras: Extra[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  nights: number;
  guests: number;
  currency: string;
  onContinue: () => void;
}

export function ExtrasStep({ extras, selected, onToggle, nights, guests, currency, onContinue }: ExtrasStepProps) {
  return (
    <Panel title="Add anything to your stay?" description="These are optional. You can skip this step.">
      <ul className="space-y-2">
        {extras.map((extra) => {
          const on = selected.has(extra.id);
          const unit = extraUnitLabel(extra);
          return (
            <li key={extra.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onToggle(extra.id)}
                className={cx(
                  'flex min-h-11 w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left',
                  on ? 'border-primary bg-primary-soft' : 'border-control bg-surface hover:bg-sunken',
                )}
              >
                <span
                  aria-hidden
                  className={cx('mt-0.5 grid size-5 shrink-0 place-items-center rounded border', on ? 'border-primary bg-primary text-on-primary' : 'border-control')}
                >
                  {on && <Check size={14} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{extra.name}</span>
                    <span className="shrink-0 text-sm font-semibold tabular">+{formatCurrency(extraPrice(extra, nights, guests), currency)}</span>
                  </span>
                  {unit && <span className="block text-sm text-muted tabular">{formatCurrency(extra.price, currency)} {unit}</span>}
                  {extra.description && <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{extra.description}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-col gap-2">
        <Button onClick={onContinue}>{selected.size > 0 ? `Continue with ${selected.size} extra${selected.size === 1 ? '' : 's'}` : 'Skip extras'}</Button>
      </div>
    </Panel>
  );
}
