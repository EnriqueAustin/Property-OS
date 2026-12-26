'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataList, ErrorState, Field, Input, Money, Notice, PageHeader, Panel, Select, Skeleton } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { todayYmd } from '../../lib/dates';

type LevyType = 'per_night' | 'per_guest_per_night' | 'percentage';

interface LevySettings {
  enabled: boolean;
  levy_type: LevyType;
  levy_amount: number;
  levy_percent: number;
  levy_name: string;
  exempt_children_under: number | null;
  include_in_total: boolean;
}

interface MonthlyReport {
  month: number;
  monthName?: string;
  bookingCount: number;
  totalLevy: number;
  guestNights: number;
}

const DEFAULTS: LevySettings = {
  enabled: false,
  levy_type: 'per_guest_per_night',
  levy_amount: 1,
  levy_percent: 0,
  levy_name: 'Tourism levy',
  exempt_children_under: null,
  include_in_total: true,
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function TourismLevyPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const canSeeSettings = can('settings:view');
  const canEdit = can('settings:manage');
  const [year, setYear] = useState(() => Number(todayYmd().slice(0, 4)));
  const [settings, setSettings] = useState<LevySettings | null>(null);
  const [months, setMonths] = useState<MonthlyReport[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  const loadReport = useCallback(async () => {
    if (!propertyId) return;
    setMonths(null);
    setError('');
    try {
      const res = await api.get<{ months?: MonthlyReport[] } | MonthlyReport[]>(`/properties/${propertyId}/tourism-levy/report/monthly?year=${year}`);
      const list = Array.isArray(res) ? res : res?.months;
      setMonths(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The levy report didn't load.");
    }
  }, [propertyId, year]);

  useEffect(() => { void loadReport(); }, [loadReport]);

  useEffect(() => {
    if (!propertyId || !canSeeSettings) return;
    api
      .get<Partial<LevySettings> | null>(`/properties/${propertyId}/tourism-levy/settings`)
      .then((s) =>
        setSettings(
          s
            ? {
                enabled: !!s.enabled,
                levy_type: s.levy_type ?? 'per_night',
                levy_amount: Number(s.levy_amount) || 0,
                levy_percent: Number(s.levy_percent) || 0,
                levy_name: s.levy_name || DEFAULTS.levy_name,
                exempt_children_under: s.exempt_children_under ?? null,
                include_in_total: s.include_in_total ?? true,
              }
            : DEFAULTS,
        ),
      )
      .catch((err: unknown) => {
        setSettings(DEFAULTS);
        setSaveError(err instanceof Error ? err.message : "Your levy settings didn't load.");
      });
  }, [propertyId, canSeeSettings]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId || !settings) return;
    setSaving(true);
    setSaved(false);
    setSaveError('');
    try {
      await api.patch(`/properties/${propertyId}/tourism-levy/settings`, {
        enabled: settings.enabled,
        levy_type: settings.levy_type,
        levy_amount: Number(settings.levy_amount) || 0,
        levy_percent: Number(settings.levy_percent) || 0,
        levy_name: settings.levy_name.trim() || DEFAULTS.levy_name,
        ...(settings.exempt_children_under != null ? { exempt_children_under: Number(settings.exempt_children_under) || 0 } : {}),
        include_in_total: settings.include_in_total,
      });
      setSaved(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "The settings weren't saved.");
    } finally {
      setSaving(false);
    }
  };

  const set = (patch: Partial<LevySettings>) => {
    setSaved(false);
    setSettings((s) => (s ? { ...s, ...patch } : s));
  };

  const total = (months ?? []).reduce((sum, m) => sum + (m.totalLevy || 0), 0);
  const charged = (months ?? []).reduce((sum, m) => sum + (m.bookingCount || 0), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Tourism levy" description="What you charge guests on top of the room rate, and what you have charged so far, to pay over to the municipality or tourism board." />

      <Panel
        flush
        title={`Levy charged in ${year}`}
        description="Levy added to bookings, grouped by the month of check-in. It counts bookings the levy was charged on, whether or not the guest has paid."
        actions={
          <span className="flex items-center gap-1">
            <Button size="sm" variant="secondary" onClick={() => setYear(year - 1)} aria-label={`Show ${year - 1}`}>{year - 1}</Button>
            <Button size="sm" variant="secondary" onClick={() => setYear(year + 1)} aria-label={`Show ${year + 1}`}>{year + 1}</Button>
          </span>
        }
      >
        {months && months.length > 0 && (
          <p className="border-b border-border px-4 py-3 text-sm md:px-5">
            <Money amount={total} className="font-semibold" /> across {charged} {charged === 1 ? 'booking' : 'bookings'} in {year}.
          </p>
        )}
        {error ? (
          <ErrorState message={error} onRetry={loadReport} />
        ) : (
          <DataList
            label={`Tourism levy by month, ${year}`}
            rows={months}
            rowKey={(m) => String(m.month)}
            columns={[
              { key: 'm', header: 'Month', cell: (m) => MONTHS[m.month - 1] },
              { key: 'b', header: 'Bookings', align: 'right', cell: (m) => m.bookingCount },
              { key: 'g', header: 'Guest nights', align: 'right', cell: (m) => m.guestNights },
              { key: 'l', header: 'Levy', align: 'right', cell: (m) => <Money amount={m.totalLevy} /> },
            ]}
            phone={(m) => ({
              title: MONTHS[m.month - 1],
              aside: <Money amount={m.totalLevy} className="font-medium" />,
              detail: `${m.bookingCount} ${m.bookingCount === 1 ? 'booking' : 'bookings'}, ${m.guestNights} guest nights`,
            })}
            empty={{ title: `No levy charged in ${year}`, body: 'Turn the levy on below and it will be added to new bookings.' }}
          />
        )}
      </Panel>

      {canSeeSettings && (
        <Panel title="Levy settings" description="Changes apply to new bookings. Bookings already made keep the levy they were charged.">
          {!settings ? (
            <div role="status" aria-label="Loading" className="space-y-3"><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /></div>
          ) : (
            <form onSubmit={save} className="space-y-4">
              {saved && <Notice tone="positive">Levy settings saved.</Notice>}
              {saveError && <Notice tone="critical">{saveError}</Notice>}
              <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
                <input type="checkbox" className="size-5" checked={settings.enabled} disabled={!canEdit} onChange={(e) => set({ enabled: e.target.checked })} />
                Charge a tourism levy on bookings
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="How it is worked out">
                  <Select value={settings.levy_type} disabled={!canEdit} onChange={(e) => set({ levy_type: e.target.value as LevyType })}>
                    <option value="per_night">Per room night</option>
                    <option value="per_guest_per_night">Per guest per night</option>
                    <option value="percentage">Percentage of the booking</option>
                  </Select>
                </Field>
                {settings.levy_type === 'percentage' ? (
                  <Field label="Percentage">
                    <Input type="number" inputMode="decimal" step="0.01" min={0} max={100} disabled={!canEdit} value={settings.levy_percent} onChange={(e) => set({ levy_percent: Number(e.target.value) })} />
                  </Field>
                ) : (
                  <Field label="Amount in rand">
                    <Input type="number" inputMode="decimal" step="0.01" min={0} disabled={!canEdit} value={settings.levy_amount} onChange={(e) => set({ levy_amount: Number(e.target.value) })} />
                  </Field>
                )}
                <Field label="No levy for children under" optional hint="Age in years. Leave empty to charge for every child.">
                  <Input type="number" inputMode="numeric" min={0} disabled={!canEdit} value={settings.exempt_children_under ?? ''} onChange={(e) => set({ exempt_children_under: e.target.value === '' ? null : Number(e.target.value) })} />
                </Field>
                <Field label="Name on the invoice">
                  <Input maxLength={100} disabled={!canEdit} value={settings.levy_name} onChange={(e) => set({ levy_name: e.target.value })} />
                </Field>
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5" checked={settings.include_in_total} disabled={!canEdit} onChange={(e) => set({ include_in_total: e.target.checked })} />
                Add the levy to the price the guest pays
              </label>
              {canEdit ? <Button type="submit" loading={saving}>Save levy settings</Button> : <p className="text-sm text-muted">Only the owner or a manager can change these.</p>}
            </form>
          )}
        </Panel>
      )}
    </div>
  );
}
