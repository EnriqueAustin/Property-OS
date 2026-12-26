'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, Money, PageHeader, Panel, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { useFlash } from '../_catalog/flash';
import { signedPercent } from '../_catalog/text';
import { asList, errorText, useLoad } from '../_catalog/use-load';
import { RuleDialog } from './rule-dialog';
import { RULE_TYPES, ruleSentence, type PricingRule, type RoomTypeLite } from './rule-text';
import { SeasonDialog, type Season } from './season-dialog';

type Deleting = { kind: 'rule'; item: PricingRule } | { kind: 'season'; item: Season } | null;

function seasonDates(s: Season): string {
  return `${formatDate(s.start_date.slice(0, 10))} to ${formatDate(s.end_date.slice(0, 10))}`;
}

function seasonLimits(s: Season): string {
  return [
    s.min_stay && `At least ${s.min_stay} nights`,
    s.max_stay && `At most ${s.max_stay} nights`,
    s.closed_to_arrival && 'No check-ins',
    s.closed_to_departure && 'No check-outs',
    s.stop_sell && 'Closed to new bookings',
  ]
    .filter(Boolean)
    .join(', ');
}

function SeasonPrice({ season }: { season: Season }) {
  if (season.price_override != null) return <><Money amount={season.price_override} /> a night</>;
  if (season.price_modifier != null) return <>{signedPercent(season.price_modifier)}</>;
  return <>Normal price</>;
}

export default function PricingPage() {
  const { can } = useAuth();
  const canRules = can('pricing:manage');
  const canSeasons = can('inventory:manage');
  const { show, notice } = useFlash();
  const rules = useLoad(async (id) => {
    const [list, types] = await Promise.all([
      api.get<PricingRule[] | { data: PricingRule[] }>(`/properties/${id}/pricing-rules`),
      api.get<RoomTypeLite[] | { data: RoomTypeLite[] }>(`/properties/${id}/room-types`),
    ]);
    return { rules: asList(list), types: asList(types) };
  });
  const seasons = useLoad(async (id) => asList(await api.get<Season[] | { data: Season[] }>(`/properties/${id}/rate-periods`)));
  const [ruleEdit, setRuleEdit] = useState<{ rule: PricingRule | null } | null>(null);
  const [seasonEdit, setSeasonEdit] = useState<{ season: Season | null } | null>(null);
  const [deleting, setDeleting] = useState<Deleting>(null);
  const [busy, setBusy] = useState(false);
  const propertyId = rules.propertyId;
  const types = rules.data?.types ?? [];
  const typeName = (id: string | null) => (id ? types.find((t) => t.id === id)?.name ?? 'One room type' : 'All room types');

  const confirmDelete = async () => {
    if (!deleting || !propertyId) return;
    setBusy(true);
    const path = deleting.kind === 'rule' ? 'pricing-rules' : 'rate-periods';
    try {
      await api.delete(`/properties/${propertyId}/${path}/${deleting.item.id}`);
      show(`${deleting.item.name} deleted.`);
      setRuleEdit(null);
      setSeasonEdit(null);
      void (deleting.kind === 'rule' ? rules.reload() : seasons.reload());
    } catch (err) {
      show(errorText(err, 'It was not deleted.'), 'critical');
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  };

  const saved = (reload: () => Promise<void>) => (message: string) => {
    setRuleEdit(null);
    setSeasonEdit(null);
    show(message);
    void reload();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Pricing"
        description="Your room types carry the normal nightly price. Rules and seasons change it for particular nights or stays."
      />
      {notice}
      <Panel
        flush
        title="Pricing rules"
        description="When several rules fit a night they all apply, one after another. For long stays, only the best fit counts."
        actions={canRules && <Button size="sm" icon={<Plus size={16} aria-hidden />} onClick={() => setRuleEdit({ rule: null })}>Add rule</Button>}
      >
        <DataList
          label="Pricing rules"
          rows={rules.data?.rules ?? null}
          rowKey={(r) => r.id}
          loading={rules.loading}
          error={rules.error && !rules.data ? rules.error : undefined}
          onRetry={rules.retry}
          onOpen={canRules ? (r) => setRuleEdit({ rule: r }) : undefined}
          openLabel={(r) => `Edit ${r.name}`}
          empty={{
            title: 'No pricing rules yet',
            body: 'A rule changes the price on its own, such as 15% off stays of 7 nights or more, or 10% more on weekends.',
            action: canRules ? <Button onClick={() => setRuleEdit({ rule: null })}>Add your first rule</Button> : undefined,
          }}
          columns={[
            { key: 'rule', header: 'Rule', cell: (r) => <>{ruleSentence(r)}<span className="block text-sm font-normal text-muted">{r.name} · {RULE_TYPES[r.rule_type]}</span></> },
            { key: 'type', header: 'Room type', cell: (r) => typeName(r.room_type_id) },
            { key: 'status', header: 'Status', cell: (r) => <Status value={r.is_active ? 'working' : 'paused'} label={r.is_active ? 'Working' : 'Paused'} tone={r.is_active ? 'positive' : 'neutral'} /> },
          ]}
          phone={(r) => ({
            title: ruleSentence(r),
            aside: r.is_active ? undefined : <Status value="paused" label="Paused" />,
            detail: `${r.name} · ${typeName(r.room_type_id)}`,
          })}
        />
      </Panel>
      <Panel
        flush
        title="Seasons and stay limits"
        description="Set a price, a minimum stay or closed dates for a stretch of the calendar, like the December holidays."
        actions={canSeasons && <Button size="sm" icon={<Plus size={16} aria-hidden />} onClick={() => setSeasonEdit({ season: null })}>Add season</Button>}
      >
        <DataList
          label="Seasons and stay limits"
          rows={seasons.data}
          rowKey={(s) => s.id}
          loading={seasons.loading}
          error={seasons.error && !seasons.data ? seasons.error : undefined}
          onRetry={seasons.retry}
          onOpen={canSeasons ? (s) => setSeasonEdit({ season: s }) : undefined}
          openLabel={(s) => `Edit ${s.name}`}
          empty={{
            title: 'No seasons yet',
            body: 'Without one, every night uses the normal price. Add a season for peak weeks, or to require a minimum stay.',
            action: canSeasons ? <Button onClick={() => setSeasonEdit({ season: null })}>Add a season</Button> : undefined,
          }}
          columns={[
            { key: 'name', header: 'Season', cell: (s) => <>{s.name}<span className="block text-sm font-normal text-muted">{seasonDates(s)}</span></> },
            { key: 'type', header: 'Room type', cell: (s) => typeName(s.room_type_id) },
            { key: 'price', header: 'Price', cell: (s) => <SeasonPrice season={s} /> },
            { key: 'limits', header: 'Limits', wideOnly: true, cell: (s) => seasonLimits(s) || '–' },
            { key: 'status', header: 'Status', cell: (s) => <Status value={s.is_active ? 'working' : 'paused'} label={s.is_active ? 'Working' : 'Paused'} tone={s.is_active ? 'positive' : 'neutral'} /> },
          ]}
          phone={(s) => ({
            title: s.name,
            aside: <SeasonPrice season={s} />,
            detail: [seasonDates(s), typeName(s.room_type_id), seasonLimits(s), !s.is_active && 'Paused'].filter(Boolean).join(' · '),
          })}
        />
      </Panel>
      {propertyId && (
        <>
          <RuleDialog open={!!ruleEdit} propertyId={propertyId} roomTypes={types} rule={ruleEdit?.rule ?? null} onClose={() => setRuleEdit(null)} onSaved={saved(rules.reload)} onDelete={(item) => setDeleting({ kind: 'rule', item })} />
          <SeasonDialog open={!!seasonEdit} propertyId={propertyId} roomTypes={types} season={seasonEdit?.season ?? null} onClose={() => setSeasonEdit(null)} onSaved={saved(seasons.reload)} onDelete={(item) => setDeleting({ kind: 'season', item })} />
        </>
      )}
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.item.name ?? 'this'}?`} confirmLabel="Delete" busy={busy} onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
        Prices go back to what they would be without it. To keep it but stop it applying, untick “Working” instead.
      </ConfirmDialog>
    </div>
  );
}
