'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button, Field, Input, Select, Textarea } from '../components/ui';

export interface PlaceForm {
  name: string;
  property_type: string;
  city: string;
  province: string;
  email: string;
  phone: string;
  address_line1: string;
  postal_code: string;
  check_in_time: string;
  check_out_time: string;
}

export interface RoomRow {
  key: number;
  name: string;
  price: string;
  guests: string;
  count: string;
}

export interface PayForm {
  eftEnabled: boolean;
  eftBankName: string;
  eftAccountHolder: string;
  eftAccountNumber: string;
  eftBranchCode: string;
  eftAccountType: string;
  eftHoldHours: string;
  depositRequired: boolean;
  depositPercentage: string;
  cancellationPolicy: string;
  minStay: string;
  maxStay: string;
  wifiName: string;
  wifiPassword: string;
  houseRules: string;
  localTips: string;
}

type Errors = Record<string, string | undefined>;

const PROPERTY_TYPES = [
  { value: 'guesthouse', label: 'Guest house' },
  { value: 'bnb', label: 'B&B' },
  { value: 'lodge', label: 'Lodge' },
  { value: 'hotel', label: 'Hotel' },
];

const MORE = 'mt-5 rounded-md border border-border [&_summary]:min-h-11';

function More({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className={MORE}>
      <summary className="flex cursor-pointer items-center px-4 text-sm font-medium">{title}</summary>
      <div className="space-y-4 border-t border-border p-4">{children}</div>
    </details>
  );
}

export function PlaceStep({ value, errors, onChange }: { value: PlaceForm; errors: Errors; onChange: (patch: Partial<PlaceForm>) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Name of your place" error={errors.name}>
        <Input name="name" autoComplete="organization" value={value.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Seaside Guesthouse" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select value={value.property_type} onChange={(e) => onChange({ property_type: e.target.value })}>
            {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
        <Field label="Town or city" error={errors.city}>
          <Input name="city" autoComplete="address-level2" value={value.city} onChange={(e) => onChange({ city: e.target.value })} placeholder="Knysna" />
        </Field>
        <Field label="Email guests can reach you on" error={errors.email}>
          <Input name="email" type="email" autoComplete="email" value={value.email} onChange={(e) => onChange({ email: e.target.value })} />
        </Field>
        <Field label="Phone" optional>
          <Input name="phone" type="tel" autoComplete="tel" value={value.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="082 123 4567" />
        </Field>
      </div>
      <More title="Address, province and check-in times">
        <Field label="Street address" optional>
          <Input name="address" autoComplete="street-address" value={value.address_line1} onChange={(e) => onChange({ address_line1: e.target.value })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Province" optional>
            <Input name="province" autoComplete="address-level1" value={value.province} onChange={(e) => onChange({ province: e.target.value })} />
          </Field>
          <Field label="Postal code" optional>
            <Input name="postal" autoComplete="postal-code" inputMode="numeric" value={value.postal_code} onChange={(e) => onChange({ postal_code: e.target.value })} />
          </Field>
          <Field label="Check-in from">
            <Input type="time" value={value.check_in_time} onChange={(e) => onChange({ check_in_time: e.target.value })} />
          </Field>
          <Field label="Check-out by">
            <Input type="time" value={value.check_out_time} onChange={(e) => onChange({ check_out_time: e.target.value })} />
          </Field>
        </div>
      </More>
    </div>
  );
}

interface RoomsStepProps {
  rows: RoomRow[];
  errors: Record<number, Errors>;
  onChange: (key: number, patch: Partial<RoomRow>) => void;
  onAdd: () => void;
  onRemove: (key: number) => void;
}

export function RoomsStep({ rows, errors, onChange, onAdd, onRemove }: RoomsStepProps) {
  return (
    <div className="space-y-4">
      {rows.map((row, i) => (
        <fieldset key={row.key} className="rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-medium">Room type {i + 1}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors[row.key]?.name} className="sm:col-span-2">
              <Input value={row.name} onChange={(e) => onChange(row.key, { name: e.target.value })} placeholder="Garden Room" />
            </Field>
            <Field label="Price per night (rand)" error={errors[row.key]?.price}>
              <Input type="number" inputMode="decimal" min={0} value={row.price} onChange={(e) => onChange(row.key, { price: e.target.value })} />
            </Field>
            <Field label="Most guests" error={errors[row.key]?.guests}>
              <Input type="number" inputMode="numeric" min={1} max={20} value={row.guests} onChange={(e) => onChange(row.key, { guests: e.target.value })} />
            </Field>
            <Field label="How many rooms of this type?" error={errors[row.key]?.count}>
              <Input type="number" inputMode="numeric" min={1} max={100} value={row.count} onChange={(e) => onChange(row.key, { count: e.target.value })} />
            </Field>
          </div>
          {rows.length > 1 && (
            <Button variant="quiet" size="sm" className="-ml-3 mt-3 text-critical hover:bg-critical-soft" icon={<Trash2 size={16} />} onClick={() => onRemove(row.key)}>
              Remove {row.name.trim() || `room type ${i + 1}`}
            </Button>
          )}
        </fieldset>
      ))}
      <Button variant="secondary" icon={<Plus size={16} />} onClick={onAdd}>Add another room type</Button>
    </div>
  );
}

interface PayStepProps {
  value: PayForm;
  errors: Errors;
  onChange: (patch: Partial<PayForm>) => void;
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-primary" />
      {children}
    </label>
  );
}

export function PayStep({ value, errors, onChange }: PayStepProps) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-base font-semibold">Bank transfer (EFT)</h3>
        <Check checked={value.eftEnabled} onChange={(eftEnabled) => onChange({ eftEnabled })}>
          Guests can pay by bank transfer
        </Check>
        {value.eftEnabled && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank" error={errors.eftBankName}>
              <Input value={value.eftBankName} onChange={(e) => onChange({ eftBankName: e.target.value })} placeholder="FNB" />
            </Field>
            <Field label="Account holder" error={errors.eftAccountHolder}>
              <Input value={value.eftAccountHolder} onChange={(e) => onChange({ eftAccountHolder: e.target.value })} />
            </Field>
            <Field label="Account number" error={errors.eftAccountNumber}>
              <Input inputMode="numeric" autoComplete="off" value={value.eftAccountNumber} onChange={(e) => onChange({ eftAccountNumber: e.target.value })} />
            </Field>
            <Field label="Branch code" error={errors.eftBranchCode}>
              <Input inputMode="numeric" autoComplete="off" value={value.eftBranchCode} onChange={(e) => onChange({ eftBranchCode: e.target.value })} />
            </Field>
            <Field label="Account type">
              <Select value={value.eftAccountType} onChange={(e) => onChange({ eftAccountType: e.target.value })}>
                <option value="cheque">Cheque</option>
                <option value="savings">Savings</option>
              </Select>
            </Field>
            <Field label="Keep the room for (hours)" error={errors.eftHoldHours} hint="How long an unpaid booking keeps its room.">
              <Input type="number" inputMode="numeric" min={1} max={168} value={value.eftHoldHours} onChange={(e) => onChange({ eftHoldHours: e.target.value })} />
            </Field>
          </div>
        )}
        <p className="text-sm text-muted">
          To take cards and instant EFT you need your own PayFast account. Add its details in Settings once you have it.
        </p>
      </section>

      <section className="space-y-3 border-t border-border pt-6">
        <h3 className="text-base font-semibold">Deposit and cancellation</h3>
        <Check checked={value.depositRequired} onChange={(depositRequired) => onChange({ depositRequired })}>
          Ask for a deposit on online bookings
        </Check>
        {value.depositRequired && (
          <Field label="Deposit (% of the stay)" error={errors.depositPercentage} className="max-w-48">
            <Input type="number" inputMode="numeric" min={1} max={100} value={value.depositPercentage} onChange={(e) => onChange({ depositPercentage: e.target.value })} />
          </Field>
        )}
        <Field label="Cancellation policy">
          <Textarea value={value.cancellationPolicy} onChange={(e) => onChange({ cancellationPolicy: e.target.value })} />
        </Field>
      </section>

      <More title="Stay length and guest information">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Shortest stay (nights)" error={errors.minStay}>
            <Input type="number" inputMode="numeric" min={1} value={value.minStay} onChange={(e) => onChange({ minStay: e.target.value })} />
          </Field>
          <Field label="Longest stay (nights)" error={errors.maxStay}>
            <Input type="number" inputMode="numeric" min={1} value={value.maxStay} onChange={(e) => onChange({ maxStay: e.target.value })} />
          </Field>
          <Field label="Wi-Fi name" optional>
            <Input autoComplete="off" value={value.wifiName} onChange={(e) => onChange({ wifiName: e.target.value })} />
          </Field>
          <Field label="Wi-Fi password" optional>
            <Input autoComplete="off" value={value.wifiPassword} onChange={(e) => onChange({ wifiPassword: e.target.value })} />
          </Field>
        </div>
        <Field label="House rules" optional>
          <Textarea value={value.houseRules} onChange={(e) => onChange({ houseRules: e.target.value })} placeholder="No smoking indoors. Quiet after 10 pm." />
        </Field>
        <Field label="Local tips" optional>
          <Textarea value={value.localTips} onChange={(e) => onChange({ localTips: e.target.value })} placeholder="Restaurants, beaches, transport." />
        </Field>
      </More>
    </div>
  );
}
