'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../lib/auth-context';
import { api } from '../lib/api';
import { Button, ErrorState, Notice, Skeleton } from '../components/ui';
import { Wordmark } from '../components/marketing/brand';
import { PlaceStep, RoomsStep, PayStep, type PayForm, type PlaceForm, type RoomRow } from './steps';
import Done from './done';

type StepId = 'place' | 'rooms' | 'pay' | 'done';

const STEPS: { id: StepId; label: string; title: string; intro: string }[] = [
  { id: 'place', label: 'Your place', title: 'Tell us about your place', intro: 'Just enough for guests to know who they are booking with.' },
  { id: 'rooms', label: 'Rooms', title: 'Add your first room type', intro: 'Start with one type, for example your most common room. You can add the rest later.' },
  { id: 'pay', label: 'Payments', title: 'How do guests pay?', intro: 'This is what guests see when they book.' },
  { id: 'done', label: 'Booking link', title: 'You are ready for bookings', intro: 'Share this link wherever guests find you.' },
];

const newRow = (key: number): RoomRow => ({ key, name: '', price: '', guests: '2', count: '1' });

const EMPTY_PLACE: PlaceForm = {
  name: '', property_type: 'guesthouse', city: '', province: '', email: '', phone: '',
  address_line1: '', postal_code: '', check_in_time: '14:00', check_out_time: '10:00',
};

const EMPTY_PAY: PayForm = {
  eftEnabled: true, eftBankName: '', eftAccountHolder: '', eftAccountNumber: '', eftBranchCode: '',
  eftAccountType: 'cheque', eftHoldHours: '48', depositRequired: true, depositPercentage: '50',
  cancellationPolicy: 'Free cancellation up to 48 hours before check-in.', minStay: '1', maxStay: '30',
  wifiName: '', wifiPassword: '', houseRules: '', localTips: '',
};

interface Listed { id: string; is_active?: boolean }
interface PropertyDetails { slug: string; name: string; is_published?: boolean }
interface PaymentSettings { eft_enabled?: boolean; payfast_enabled?: boolean; snapscan_enabled?: boolean }

const list = <T extends Listed>(res: T[] | { data: T[] }) =>
  (Array.isArray(res) ? res : res.data ?? []).filter((x) => x.is_active !== false);

const whole = (v: string) => Number.parseInt(v, 10);
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export default function SetupPage() {
  const { user, property, properties, loading, selectProperty, refreshProperties, can, role, permissionsLoading } = useAuth();
  const router = useRouter();

  const [step, setStep] = useState<StepId | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [rowErrors, setRowErrors] = useState<Record<number, Record<string, string | undefined>>>({});

  const [propertyId, setPropertyId] = useState('');
  const [details, setDetails] = useState<PropertyDetails | null>(null);
  const [place, setPlace] = useState<PlaceForm>(EMPTY_PLACE);
  const [rows, setRows] = useState<RoomRow[]>([newRow(1)]);
  const [pay, setPay] = useState<PayForm>(EMPTY_PAY);
  const [counts, setCounts] = useState({ roomTypes: 0, rooms: 0 });
  const [hasPayment, setHasPayment] = useState(false);
  const nextKey = useRef(2);
  const resumedFor = useRef('');
  // Room types already created by a failed attempt, so retrying doesn't duplicate them.
  const created = useRef<Map<number, { id: string; rooms: number }>>(new Map());

  const resume = useCallback(async (id: string) => {
    setLoadError('');
    try {
      const [prop, types, rooms, payment] = await Promise.all([
        api.get<PropertyDetails>(`/properties/${id}`),
        api.get<Listed[] | { data: Listed[] }>(`/properties/${id}/room-types`),
        api.get<Listed[] | { data: Listed[] }>(`/properties/${id}/rooms`),
        api.get<PaymentSettings>(`/properties/${id}/payment-settings`),
      ]);
      const typeCount = list(types).length;
      const online = !!(payment.eft_enabled || payment.payfast_enabled || payment.snapscan_enabled);
      setDetails(prop);
      setCounts({ roomTypes: typeCount, rooms: list(rooms).length });
      setHasPayment(online);
      setStep(typeCount === 0 ? 'rooms' : prop.is_published ? 'done' : 'pay');
    } catch (err) {
      setLoadError(errorText(err, 'We could not load your property.'));
    }
  }, []);

  useEffect(() => {
    if (loading || permissionsLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (properties.length === 0) {
      setStep('place');
      setPlace((p) => ({ ...p, email: p.email || user.email }));
      return;
    }
    if (!property || !role) return;
    if (!can('settings:manage')) {
      router.replace('/dashboard');
      return;
    }
    if (resumedFor.current === property.id) return;
    resumedFor.current = property.id;
    setPropertyId(property.id);
    void resume(property.id);
  }, [loading, permissionsLoading, user, properties.length, property, role, can, router, resume]);

  const savePlace = async () => {
    const problems: Record<string, string> = {};
    if (!place.name.trim()) problems.name = 'Enter the name of your place.';
    if (!place.city.trim()) problems.city = 'Enter the town or city.';
    if (!place.email.trim()) problems.email = 'Enter an email address.';
    setErrors(problems);
    if (Object.keys(problems).length) return;

    // Blank optional fields are dropped because the API rejects empty strings for email, phone and so on.
    const payload = Object.fromEntries(
      Object.entries(place)
        .map(([k, v]) => [k, v.trim()] as const)
        .filter(([k, v]) => k === 'name' || k === 'property_type' || v !== ''),
    );
    const res = await api.post<PropertyDetails & { id: string }>('/properties', payload);
    setPropertyId(res.id);
    setDetails(res);
    setStep('rooms');
  };

  const saveRooms = async () => {
    const all: Record<number, Record<string, string>> = {};
    for (const r of rows) {
      const p: Record<string, string> = {};
      if (!r.name.trim()) p.name = 'Give this room type a name.';
      if (!(Number(r.price) > 0)) p.price = 'Enter the price for one night.';
      if (!(whole(r.guests) >= 1 && whole(r.guests) <= 20)) p.guests = 'Enter a number from 1 to 20.';
      if (!(whole(r.count) >= 1 && whole(r.count) <= 100)) p.count = 'Enter a number from 1 to 100.';
      if (Object.keys(p).length) all[r.key] = p;
    }
    setRowErrors(all);
    if (Object.keys(all).length) return;

    for (const r of rows) {
      const made = created.current.get(r.key) ?? { id: '', rooms: 0 };
      if (!made.id) {
        const type = await api.post<{ id: string }>(`/properties/${propertyId}/room-types`, {
          name: r.name.trim(),
          base_price: Number(r.price),
          max_occupancy: whole(r.guests),
        });
        made.id = type.id;
        created.current.set(r.key, made);
      }
      const total = whole(r.count);
      while (made.rooms < total) {
        await api.post(`/properties/${propertyId}/rooms`, { room_type_id: made.id, name: `${r.name.trim()} ${made.rooms + 1}` });
        made.rooms += 1;
      }
    }
    setCounts({ roomTypes: rows.length, rooms: rows.reduce((sum, r) => sum + whole(r.count), 0) });
    setStep('pay');
  };

  const savePay = async () => {
    const problems: Record<string, string> = {};
    if (pay.eftEnabled) {
      if (!pay.eftBankName.trim()) problems.eftBankName = 'Enter the bank.';
      if (!pay.eftAccountHolder.trim()) problems.eftAccountHolder = 'Enter the account holder.';
      if (!pay.eftAccountNumber.trim()) problems.eftAccountNumber = 'Enter the account number.';
      if (!pay.eftBranchCode.trim()) problems.eftBranchCode = 'Enter the branch code.';
      const hold = whole(pay.eftHoldHours);
      if (!(hold >= 1 && hold <= 168)) problems.eftHoldHours = 'Enter a whole number from 1 to 168.';
    }
    if (pay.depositRequired && !(Number(pay.depositPercentage) >= 1 && Number(pay.depositPercentage) <= 100)) {
      problems.depositPercentage = 'Enter a percentage from 1 to 100.';
    }
    if (!(whole(pay.minStay) >= 1)) problems.minStay = 'Enter 1 or more.';
    if (!(whole(pay.maxStay) >= Math.max(1, whole(pay.minStay) || 1))) problems.maxStay = 'This must be at least the shortest stay.';
    setErrors(problems);
    if (Object.keys(problems).length) return;

    if (pay.eftEnabled) {
      await api.patch(`/properties/${propertyId}/payment-settings`, {
        eftEnabled: true,
        eftBankName: pay.eftBankName.trim(),
        eftAccountHolder: pay.eftAccountHolder.trim(),
        eftAccountNumber: pay.eftAccountNumber.trim(),
        eftBranchCode: pay.eftBranchCode.trim(),
        eftAccountType: pay.eftAccountType,
        // 48 is the server default; only send a change.
        ...(whole(pay.eftHoldHours) !== 48 && { eftHoldHours: whole(pay.eftHoldHours) }),
      });
    }
    await api.patch(`/properties/${propertyId}`, {
      min_stay_nights: whole(pay.minStay),
      max_stay_nights: whole(pay.maxStay),
      deposit_required: pay.depositRequired,
      deposit_percentage: pay.depositRequired ? Number(pay.depositPercentage) : 0,
      cancellation_policy: pay.cancellationPolicy,
      wifi_name: pay.wifiName,
      wifi_password: pay.wifiPassword,
      house_rules: pay.houseRules,
      local_tips: pay.localTips,
      is_published: true,
    });
    setHasPayment(pay.eftEnabled);
    setDetails((d) => (d ? { ...d, is_published: true } : d));
    await refreshProperties();
    setStep('done');
  };

  const run = async (action: () => Promise<void>, fallback: string) => {
    setSaving(true);
    setError('');
    try {
      await action();
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setSaving(false);
    }
  };

  const finish = async () => {
    const all = await refreshProperties();
    const chosen = all.find((p) => p.id === propertyId) ?? all[0];
    if (chosen) selectProperty(chosen);
    router.push('/dashboard');
  };

  if (loadError) {
    return (
      <main className="min-h-screen bg-bg px-4 py-10">
        <ErrorState title="Your setup did not load" message={loadError} onRetry={() => propertyId && void resume(propertyId)} />
      </main>
    );
  }

  const current = STEPS.find((s) => s.id === step);
  if (!current || !step) {
    return (
      <main className="mx-auto min-h-screen max-w-2xl space-y-4 bg-bg px-4 py-10" aria-busy>
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full" />
      </main>
    );
  }

  const index = STEPS.indexOf(current);

  return (
    <main className="min-h-screen bg-bg px-4 pb-16 pt-4">
      <div className="mx-auto max-w-2xl">
        <div className="-ml-1"><Wordmark /></div>

        <ol className="mt-4 grid grid-cols-4 gap-2" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s.id} aria-current={i === index ? 'step' : undefined}>
              <div className={i <= index ? 'h-1.5 rounded-full bg-primary' : 'h-1.5 rounded-full bg-border'} />
              <p className={`mt-1.5 text-xs sm:text-sm ${i === index ? 'font-semibold' : 'text-muted'}`}>
                <span className="sr-only">Step {i + 1}: </span>{s.label}
              </p>
            </li>
          ))}
        </ol>

        <div className="mt-6 rounded-lg border border-border bg-surface p-5 sm:p-6">
          <h1 className="text-2xl font-semibold">{current.title}</h1>
          <p className="mt-1 text-sm text-muted">{current.intro}</p>

          <div className="mt-6">
            {error && <Notice tone="critical" className="mb-5">{error}</Notice>}

            {step === 'place' && <PlaceStep value={place} errors={errors} onChange={(patch) => setPlace((p) => ({ ...p, ...patch }))} />}
            {step === 'rooms' && (
              <RoomsStep
                rows={rows}
                errors={rowErrors}
                onChange={(key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))}
                onAdd={() => setRows((rs) => [...rs, newRow(nextKey.current++)])}
                onRemove={(key) => setRows((rs) => rs.filter((r) => r.key !== key))}
              />
            )}
            {step === 'pay' && <PayStep value={pay} errors={errors} onChange={(patch) => setPay((p) => ({ ...p, ...patch }))} />}
            {step === 'done' && details && (
              <Done
                propertyName={details.name}
                slug={details.slug}
                published={!!details.is_published}
                hasPayment={hasPayment}
                roomTypes={counts.roomTypes}
                rooms={counts.rooms}
                onFinish={finish}
              />
            )}
          </div>

          {step !== 'done' && (
            <div className="mt-8 flex justify-end border-t border-border pt-5">
              <Button
                loading={saving}
                className="w-full sm:w-auto"
                onClick={() =>
                  run(
                    step === 'place' ? savePlace : step === 'rooms' ? saveRooms : savePay,
                    step === 'place' ? 'We could not save your place.' : step === 'rooms' ? 'We could not save your rooms.' : 'We could not save your payment settings.',
                  )
                }
              >
                {step === 'place' ? 'Next: rooms' : step === 'rooms' ? 'Next: payments' : 'Publish my booking page'}
              </Button>
            </div>
          )}
        </div>

        {step !== 'done' && propertyId && (
          <p className="mt-4 text-center text-sm text-muted">
            What you have entered is saved. You can leave and carry on from here later.
          </p>
        )}
      </div>
    </main>
  );
}
