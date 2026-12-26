'use client';

import { Button, Field, Input } from '../../components/ui';
import { addDays, monthEnd, monthStart, todayYmd } from '../../lib/dates';

export interface Period {
  startDate: string;
  endDate: string;
}

export function thisMonth(): Period {
  const today = todayYmd();
  return { startDate: monthStart(today), endDate: monthEnd(today) };
}

const day = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });

/** "1 Dec 2026 to 31 Dec 2026", the wording every figure on the page is tied to. */
export function periodLabel(p: Period): string {
  return `${day(p.startDate)} to ${day(p.endDate)}`;
}

function presets(): { label: string; period: Period }[] {
  const today = todayYmd();
  const lastMonthEnd = addDays(monthStart(today), -1);
  return [
    { label: 'This month', period: thisMonth() },
    { label: 'Last month', period: { startDate: monthStart(lastMonthEnd), endDate: lastMonthEnd } },
    { label: 'Last 3 months', period: { startDate: monthStart(addDays(monthStart(lastMonthEnd), -62)), endDate: monthEnd(today) } },
    { label: 'This year', period: { startDate: `${today.slice(0, 4)}-01-01`, endDate: `${today.slice(0, 4)}-12-31` } },
  ];
}

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const invalid = value.startDate > value.endDate;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {presets().map((p) => {
          const active = p.period.startDate === value.startDate && p.period.endDate === value.endDate;
          return (
            <Button key={p.label} size="sm" variant={active ? 'primary' : 'secondary'} aria-pressed={active} onClick={() => onChange(p.period)}>
              {p.label}
            </Button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <Field label="From">
          <Input type="date" value={value.startDate} max={value.endDate} onChange={(e) => e.target.value && onChange({ ...value, startDate: e.target.value })} />
        </Field>
        <Field label="To" error={invalid ? 'Pick a date after the start.' : undefined}>
          <Input type="date" value={value.endDate} min={value.startDate} onChange={(e) => e.target.value && onChange({ ...value, endDate: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

/** Turns a "2026-12" group key into "Dec 2026"; day and week keys pass through. */
export function periodName(key: string): string {
  if (!/^\d{4}-\d{2}$/.test(key)) return key;
  return new Date(`${key}-01T00:00:00`).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' });
}
