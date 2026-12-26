'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, Money, PageHeader, Panel, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { useFlash } from '../_catalog/flash';
import { signedPercent } from '../_catalog/text';
import { asList, errorText, useLoad } from '../_catalog/use-load';
import { POLICIES, PlanDialog, type RatePlan, type RoomTypeLite } from './plan-dialog';

function includes(plan: RatePlan): string {
  return [plan.includes_breakfast && 'Breakfast', plan.includes_parking && 'Parking', plan.includes_wifi && 'Wi-Fi'].filter(Boolean).join(', ');
}

export default function RatePlansPage() {
  const { can } = useAuth();
  const canManage = can('inventory:manage');
  const { show, notice } = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) => {
    const [types, plans] = await Promise.all([
      api.get<RoomTypeLite[] | { data: RoomTypeLite[] }>(`/properties/${id}/room-types`),
      api.get<RatePlan[] | { data: RatePlan[] }>(`/properties/${id}/rate-plans`),
    ]);
    return { types: asList(types), plans: asList(plans) };
  });
  const [editing, setEditing] = useState<{ plan: RatePlan | null } | null>(null);
  const [deleting, setDeleting] = useState<RatePlan | null>(null);
  const [busy, setBusy] = useState(false);

  const types = data?.types ?? [];
  const typeOf = (id: string) => types.find((t) => t.id === id);
  const priceOf = (plan: RatePlan) => Number(typeOf(plan.room_type_id)?.base_price ?? 0) * (1 + Number(plan.price_modifier_percent) / 100);

  const confirmDelete = async () => {
    if (!deleting || !propertyId) return;
    setBusy(true);
    try {
      await api.delete(`/properties/${propertyId}/rate-plans/${deleting.id}`);
      show(`${deleting.name} deleted.`);
      setDeleting(null);
      setEditing(null);
      void reload();
    } catch (err) {
      show(errorText(err, 'The rate plan was not deleted.'), 'critical');
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Rate plans"
        description="Different ways to sell the same room, such as bed and breakfast or non-refundable at a lower price. Each one is a change to the room type's nightly price."
        actions={
          canManage && types.length > 0 && (
            <Button icon={<Plus size={16} aria-hidden />} onClick={() => setEditing({ plan: null })}>Add rate plan</Button>
          )
        }
      />
      {notice}
      <Panel flush>
        <DataList
          label="Rate plans"
          rows={data?.plans ?? null}
          rowKey={(p) => p.id}
          loading={loading}
          error={error && !data ? error : undefined}
          onRetry={retry}
          onOpen={canManage ? (p) => setEditing({ plan: p }) : undefined}
          openLabel={(p) => `Edit ${p.name}`}
          empty={{
            title: types.length === 0 ? 'Add a room type first' : 'No rate plans yet',
            body:
              types.length === 0
                ? 'A rate plan changes the price of a room type, so it needs one to start from.'
                : 'Guests pay the room type’s normal price until you add a plan. Plans are optional.',
            action:
              canManage && types.length > 0 ? <Button onClick={() => setEditing({ plan: null })}>Add a rate plan</Button> : undefined,
          }}
          columns={[
            { key: 'name', header: 'Plan', cell: (p) => p.name },
            { key: 'type', header: 'Room type', cell: (p) => typeOf(p.room_type_id)?.name ?? '–' },
            { key: 'price', header: 'A night', align: 'right', cell: (p) => <Money amount={priceOf(p)} /> },
            { key: 'change', header: 'Change', align: 'right', cell: (p) => signedPercent(p.price_modifier_percent) },
            { key: 'cancel', header: 'Cancellation', wideOnly: true, cell: (p) => POLICIES[p.cancellation_policy] ?? p.cancellation_policy },
            { key: 'incl', header: 'Includes', wideOnly: true, cell: (p) => includes(p) || '–' },
            { key: 'status', header: 'Status', cell: (p) => <Status value={p.is_active ? 'open' : 'hidden'} label={p.is_active ? 'Open' : 'Hidden'} tone={p.is_active ? 'positive' : 'neutral'} /> },
          ]}
          phone={(p) => ({
            title: p.name,
            aside: (
              <>
                <Money amount={priceOf(p)} className="font-medium" /> <span className="text-muted">a night</span>
              </>
            ),
            detail: [typeOf(p.room_type_id)?.name, signedPercent(p.price_modifier_percent), POLICIES[p.cancellation_policy], includes(p), !p.is_active && 'Hidden']
              .filter(Boolean)
              .join(' · '),
          })}
        />
      </Panel>
      {propertyId && (
        <PlanDialog
          open={!!editing}
          propertyId={propertyId}
          roomTypes={types}
          plan={editing?.plan ?? null}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            setEditing(null);
            show(m);
            void reload();
          }}
          onDelete={setDeleting}
        />
      )}
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name ?? 'this plan'}?`} confirmLabel="Delete plan" busy={busy} onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
        Guests will no longer see this plan. To keep it but hide it, untick “Open for booking” instead.
      </ConfirmDialog>
    </div>
  );
}
