'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, PageHeader, Panel, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useFlash } from '../_catalog/flash';
import { plural } from '../_catalog/text';
import { asList, useLoad } from '../_catalog/use-load';
import { AddDialog } from './add-dialog';
import { ChannelDetail } from './channel-detail';
import { Overview } from './overview';
import { sourceLabel, STATE, type Channel, type RoomTypeLite } from './types';

export default function ChannelsPage() {
  const { can } = useAuth();
  const canManage = can('channels:manage');
  const { show, notice } = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) => {
    const [channels, types] = await Promise.all([
      api.get<Channel[] | { data: Channel[] }>(`/properties/${id}/channels`),
      api.get<RoomTypeLite[] | { data: RoomTypeLite[] }>(`/properties/${id}/room-types`),
    ]);
    return { channels: asList(channels), types: asList(types) };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);

  const channels = data?.channels ?? [];
  const selected = channels.find((c) => c.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedId) detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selectedId]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Channels"
        description="Keep your calendar in step with other booking sites so one room is never sold twice."
        actions={canManage && data && <Button icon={<Plus size={16} aria-hidden />} onClick={() => setAdding(true)}>Add calendar feed</Button>}
      />
      {notice}
      {data && <Overview channels={channels} />}
      <Panel flush title="Your connections">
        <DataList
          label="Connected sites"
          rows={data ? channels : null}
          rowKey={(c) => c.id}
          loading={loading}
          error={error && !data ? error : undefined}
          onRetry={retry}
          onOpen={(c) => setSelectedId(c.id)}
          openLabel={(c) => `Open ${c.name}`}
          empty={{
            title: 'Nothing connected yet',
            body: 'Add the calendar link from an Airbnb or Booking.com listing to stop double bookings. It takes a minute.',
            action: canManage ? <Button onClick={() => setAdding(true)}>Add a calendar feed</Button> : undefined,
          }}
          columns={[
            { key: 'name', header: 'Name', cell: (c) => c.name },
            { key: 'site', header: 'Site', cell: (c) => sourceLabel(c.type) },
            { key: 'rooms', header: 'Room types', cell: (c) => (c.type === 'channex' ? '–' : c.mappings.length || 'None linked') },
            { key: 'last', header: 'Last read', wideOnly: true, cell: (c) => (c.last_sync_at ? formatDateTime(c.last_sync_at) : 'Not yet') },
            { key: 'status', header: 'Status', cell: (c) => <Status value={c.status} label={STATE[c.status]?.[0]} tone={STATE[c.status]?.[1]} /> },
          ]}
          phone={(c) => ({
            title: c.name,
            aside: <Status value={c.status} label={STATE[c.status]?.[0]} tone={STATE[c.status]?.[1]} />,
            detail: [
              sourceLabel(c.type),
              c.type === 'channex' ? null : c.mappings.length ? plural(c.mappings.length, 'room type') : 'No room types linked',
              c.last_sync_error ? 'Last read failed' : c.last_sync_at ? `Read ${formatDateTime(c.last_sync_at)}` : 'Not read yet',
            ]
              .filter(Boolean)
              .join(' · '),
          })}
        />
      </Panel>
      <div ref={detailRef} className="scroll-mt-4">
        {selected && propertyId && (
          <ChannelDetail
            key={selected.id}
            propertyId={propertyId}
            channel={selected}
            roomTypes={data?.types ?? []}
            canManage={canManage}
            onChanged={reload}
            onRemoved={(message) => {
              setSelectedId(null);
              show(message);
              void reload();
            }}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
      {propertyId && (
        <AddDialog
          open={adding}
          propertyId={propertyId}
          onClose={() => setAdding(false)}
          onSaved={(m) => {
            setAdding(false);
            show(m);
            void reload();
          }}
        />
      )}
    </div>
  );
}
