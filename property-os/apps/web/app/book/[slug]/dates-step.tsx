'use client';

import { useState } from 'react';
import { Button, Field, Input, Notice, Panel, Select } from '../../components/ui';
import { focusFirstInvalid } from '../../components/guest/focus-error';
import { addDays, todayYmd } from '../../lib/dates';
import { formatTime } from '../../lib/format';
import type { PropertyInfo, Stay } from './types';

interface DatesStepProps {
  property: PropertyInfo;
  stay: Stay;
  onChange: (stay: Stay) => void;
  onSearch: () => void;
  searching: boolean;
  error: string;
  onAsk: () => void;
}

export function DatesStep({ property, stay, onChange, onSearch, searching, error, onAsk }: DatesStepProps) {
  const [errors, setErrors] = useState<{ checkIn?: string; checkOut?: string }>({});
  const today = todayYmd();
  const max = Math.max(property.maxOccupancyLimit, 1);

  const submit = () => {
    const next: typeof errors = {};
    if (!stay.checkIn) next.checkIn = 'Choose your check-in date.';
    else if (stay.checkIn < today) next.checkIn = 'Check-in cannot be in the past.';
    if (!stay.checkOut) next.checkOut = 'Choose your check-out date.';
    else if (stay.checkIn && stay.checkOut <= stay.checkIn) next.checkOut = 'Check-out must be after check-in.';
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }
    onSearch();
  };

  return (
    <Panel title="When are you staying?">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Field label="Check-in" error={errors.checkIn} hint={`From ${formatTime(property.checkInTime)}`}>
            <Input
              type="date"
              value={stay.checkIn}
              min={today}
              onChange={(e) => {
                const checkIn = e.target.value;
                onChange({ ...stay, checkIn, checkOut: stay.checkOut && checkIn >= stay.checkOut ? '' : stay.checkOut });
              }}
            />
          </Field>
          <Field label="Check-out" error={errors.checkOut} hint={`By ${formatTime(property.checkOutTime)}`}>
            <Input
              type="date"
              value={stay.checkOut}
              min={stay.checkIn ? addDays(stay.checkIn, 1) : today}
              onChange={(e) => onChange({ ...stay, checkOut: e.target.value })}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Adults">
            <Select value={stay.adults} onChange={(e) => onChange({ ...stay, adults: Number(e.target.value) })}>
              {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Children">
            <Select value={stay.children} onChange={(e) => onChange({ ...stay, children: Number(e.target.value) })}>
              {Array.from({ length: max }, (_, i) => i).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {error && <Notice tone="critical">{error}</Notice>}
        <div className="flex flex-col gap-2">
          <Button onClick={submit} loading={searching}>
            {searching ? 'Checking rooms' : 'See available rooms'}
          </Button>
          <Button variant="quiet" onClick={onAsk}>
            Ask a question instead
          </Button>
        </div>
      </div>
    </Panel>
  );
}
