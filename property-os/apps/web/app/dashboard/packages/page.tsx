'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, Money, PageHeader, Panel, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { useFlash } from '../_catalog/flash';
import { asList, errorText, useLoad } from '../_catalog/use-load';
import { ExtraDialog, PRICING, type Extra } from './extra-dialog';

function whereOffered(extra: Extra): string {
  if (extra.available_at_booking && extra.available_at_checkin) return 'Booking and check-in';
  if (extra.available_at_booking) return 'Booking only';
  if (extra.available_at_checkin) return 'Check-in only';
  return 'Not offered anywhere';
}

export default function ExtrasPage() {
  const { can } = useAuth();
  const canManage = can('inventory:manage');
  const { show, notice } = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) =>
    asList(await api.get<Extra[] | { data: Extra[] }>(`/properties/${id}/packages`)),
  );
  const [editing, setEditing] = useState<{ extra: Extra | null } | null>(null);
  const [deleting, setDeleting] = useState<Extra | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmDelete = async () => {
    if (!deleting || !propertyId) return;
    setBusy(true);
    try {
      await api.delete(`/properties/${propertyId}/packages/${deleting.id}`);
      show(`${deleting.name} deleted.`);
      setDeleting(null);
      setEditing(null);
      void reload();
    } catch (err) {
      show(errorText(err, 'The extra was not deleted.'), 'critical');
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Extras"
        description="Things guests can add to a stay, like breakfast, a braai pack or an airport pick-up."
        actions={canManage && <Button icon={<Plus size={16} aria-hidden />} onClick={() => setEditing({ extra: null })}>Add extra</Button>}
      />
      {notice}
      <Panel flush>
        <DataList
          label="Extras"
          rows={data}
          rowKey={(x) => x.id}
          loading={loading}
          error={error && !data ? error : undefined}
          onRetry={retry}
          onOpen={canManage ? (x) => setEditing({ extra: x }) : undefined}
          openLabel={(x) => `Edit ${x.name}`}
          empty={{
            title: 'No extras yet',
            body: 'Add the things you already sell to guests, so they can be added to a booking and shown on the invoice.',
            action: canManage ? <Button onClick={() => setEditing({ extra: null })}>Add your first extra</Button> : undefined,
          }}
          columns={[
            { key: 'name', header: 'Extra', cell: (x) => x.name },
            { key: 'category', header: 'Category', wideOnly: true, cell: (x) => x.category || '–' },
            { key: 'price', header: 'Price', align: 'right', cell: (x) => <Money amount={x.price} /> },
            { key: 'charged', header: 'Charged', cell: (x) => PRICING[x.pricing_type] ?? x.pricing_type },
            { key: 'where', header: 'Offered at', wideOnly: true, cell: whereOffered },
            { key: 'status', header: 'Status', cell: (x) => <Status value={x.is_active ? 'offered' : 'hidden'} label={x.is_active ? 'Offered' : 'Not offered'} tone={x.is_active ? 'positive' : 'neutral'} /> },
          ]}
          phone={(x) => ({
            title: x.name,
            aside: <Money amount={x.price} className="font-medium" />,
            detail: [PRICING[x.pricing_type], x.category, whereOffered(x), !x.is_active && 'Not offered'].filter(Boolean).join(' · '),
          })}
        />
      </Panel>
      {propertyId && (
        <ExtraDialog
          open={!!editing}
          propertyId={propertyId}
          extra={editing?.extra ?? null}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            setEditing(null);
            show(m);
            void reload();
          }}
          onDelete={setDeleting}
        />
      )}
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name ?? 'this extra'}?`} confirmLabel="Delete extra" busy={busy} onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
        Guests will no longer be offered it. To keep it but stop offering it, untick “Offered” instead.
      </ConfirmDialog>
    </div>
  );
}
