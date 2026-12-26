'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, PageHeader, Panel, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { useFlash } from '../_catalog/flash';
import { asList, errorText, useLoad } from '../_catalog/use-load';
import { PromoDialog, type Promo } from './promo-dialog';

function discountText(p: Promo): string {
  return p.discount_type === 'percentage' ? `${Number(p.discount_value)}% off` : `${formatCurrency(Number(p.discount_value))} off`;
}

function conditions(p: Promo): string {
  const parts: string[] = [];
  if (p.min_nights) parts.push(`stays of ${p.min_nights} nights or more`);
  if (p.min_amount) parts.push(`bookings over ${formatCurrency(Number(p.min_amount))}`);
  return parts.join(', ');
}

function validity(p: Promo): string {
  if (p.valid_from && p.valid_to) return `${formatDate(p.valid_from.slice(0, 10))} to ${formatDate(p.valid_to.slice(0, 10))}`;
  if (p.valid_from) return `From ${formatDate(p.valid_from.slice(0, 10))}`;
  if (p.valid_to) return `Until ${formatDate(p.valid_to.slice(0, 10))}`;
  return 'No end date';
}

function uses(p: Promo): string {
  return p.usage_limit ? `${p.usage_count} of ${p.usage_limit} used` : `${p.usage_count} used`;
}

export default function PromoCodesPage() {
  const { can } = useAuth();
  const canManage = can('pricing:manage');
  const { show, notice } = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) =>
    asList(await api.get<Promo[] | { data: Promo[] }>(`/properties/${id}/promo-codes`)),
  );
  const [editing, setEditing] = useState<{ promo: Promo | null } | null>(null);
  const [deleting, setDeleting] = useState<Promo | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmDelete = async () => {
    if (!deleting || !propertyId) return;
    setBusy(true);
    try {
      await api.delete(`/properties/${propertyId}/promo-codes/${deleting.id}`);
      show(`${deleting.code} deleted.`);
      setDeleting(null);
      setEditing(null);
      void reload();
    } catch (err) {
      show(errorText(err, 'The code was not deleted.'), 'critical');
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Promo codes"
        description="Codes guests type in on your own booking page. They do not apply to bookings that come from other sites."
        actions={canManage && <Button icon={<Plus size={16} aria-hidden />} onClick={() => setEditing({ promo: null })}>Add promo code</Button>}
      />
      {notice}
      <Panel flush>
        <DataList
          label="Promo codes"
          rows={data}
          rowKey={(p) => p.id}
          loading={loading}
          error={error && !data ? error : undefined}
          onRetry={retry}
          onOpen={canManage ? (p) => setEditing({ promo: p }) : undefined}
          openLabel={(p) => `Edit ${p.code}`}
          empty={{
            title: 'No promo codes yet',
            body: 'A code gives guests who book direct a percentage or a fixed amount off. Add one for a quiet month or a returning guest.',
            action: canManage ? <Button onClick={() => setEditing({ promo: null })}>Add a promo code</Button> : undefined,
          }}
          columns={[
            { key: 'code', header: 'Code', cell: (p) => <span className="tabular">{p.code}</span> },
            { key: 'offer', header: 'Offer', cell: (p) => [discountText(p), conditions(p)].filter(Boolean).join(' on ') },
            { key: 'valid', header: 'Works', wideOnly: true, cell: validity },
            { key: 'uses', header: 'Used', cell: uses },
            { key: 'status', header: 'Status', cell: (p) => <Status value={p.is_active ? 'working' : 'paused'} label={p.is_active ? 'Working' : 'Paused'} tone={p.is_active ? 'positive' : 'neutral'} /> },
          ]}
          phone={(p) => ({
            title: <span className="tabular">{p.code}</span>,
            aside: <Status value={p.is_active ? 'working' : 'paused'} label={p.is_active ? 'Working' : 'Paused'} tone={p.is_active ? 'positive' : 'neutral'} />,
            detail: [[discountText(p), conditions(p)].filter(Boolean).join(' on '), validity(p), uses(p)].join(' · '),
          })}
        />
      </Panel>
      {propertyId && (
        <PromoDialog
          open={!!editing}
          propertyId={propertyId}
          promo={editing?.promo ?? null}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            setEditing(null);
            show(m);
            void reload();
          }}
          onDelete={setDeleting}
        />
      )}
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.code ?? 'this code'}?`} confirmLabel="Delete code" busy={busy} onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
        Guests will not be able to use it any more. To stop it for now and keep it, untick “Working” instead.
      </ConfirmDialog>
    </div>
  );
}
