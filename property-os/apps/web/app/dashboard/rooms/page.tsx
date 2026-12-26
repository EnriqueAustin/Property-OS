'use client';

import { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Button, DataList, EmptyState, ErrorState, Money, PageHeader, Panel, SkeletonRows, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { useFlash } from '../_catalog/flash';
import { plural } from '../_catalog/text';
import { asList, useLoad } from '../_catalog/use-load';
import { RoomDialog } from './room-dialog';
import { RoomTypeDialog } from './room-type-dialog';
import { photoUrl, type Room, type RoomType } from './types';

type Editing<T> = { item: T | null; typeId?: string } | null;

export default function RoomsPage() {
  const { can } = useAuth();
  const canManage = can('inventory:manage');
  const { show, notice } = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) => {
    const [types, rooms] = await Promise.all([
      api.get<RoomType[] | { data: RoomType[] }>(`/properties/${id}/room-types`),
      api.get<Room[] | { data: Room[] }>(`/properties/${id}/rooms`),
    ]);
    return { types: asList(types), rooms: asList(rooms) };
  });
  const [typeDialog, setTypeDialog] = useState<Editing<RoomType>>(null);
  const [roomDialog, setRoomDialog] = useState<Editing<Room>>(null);

  const types = useMemo(
    () => [...(data?.types ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)),
    [data],
  );
  const roomsByType = useMemo(() => {
    const map = new Map<string, Room[]>();
    for (const room of data?.rooms ?? []) {
      map.set(room.room_type_id, [...(map.get(room.room_type_id) ?? []), room]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
    return map;
  }, [data]);

  const saved = (message: string) => {
    setTypeDialog(null);
    setRoomDialog(null);
    show(message);
    void reload();
  };

  const nothingSetUp = !!data && types.length === 0;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Rooms"
        description="Each room type with its rooms and nightly price. Guests book a type; you assign the room."
        actions={
          canManage && data && (
            <>
              <Button variant="secondary" icon={<Plus size={16} aria-hidden />} onClick={() => setTypeDialog({ item: null })}>Add room type</Button>
              {types.length > 0 && <Button icon={<Plus size={16} aria-hidden />} onClick={() => setRoomDialog({ item: null })}>Add room</Button>}
            </>
          )
        }
      />
      {notice}
      {error && !data ? (
        <Panel><ErrorState message={error} onRetry={retry} /></Panel>
      ) : loading || !data ? (
        <Panel flush><SkeletonRows rows={4} /></Panel>
      ) : nothingSetUp ? (
        <Panel>
          <EmptyState
            title="No rooms set up yet"
            action={canManage ? <Button onClick={() => setTypeDialog({ item: null })}>Add your first room type</Button> : undefined}
          >
            Start with a room type, such as “Garden double”, and give it a price. Then add the rooms that belong to it. Once you have a room, it can be booked.
          </EmptyState>
        </Panel>
      ) : (
        <div className="space-y-5">
          {types.map((rt) => {
            const rooms = roomsByType.get(rt.id) ?? [];
            const facts = [`Up to ${plural(rt.max_occupancy, 'guest')}`, rt.bed_type, rt.size_sqm ? `${Number(rt.size_sqm)} m²` : null].filter(Boolean).join(' · ');
            const amenities = rt.amenities.map((a) => a.amenity).join(', ');
            return (
              <Panel
                key={rt.id}
                flush
                title={
                  <span className="flex items-center gap-3">
                    {rt.photos[0] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photoUrl(rt.photos[0])} alt="" className="size-10 rounded-md object-cover" />
                    )}
                    <span>
                      {rt.name} {!rt.is_active && <Status value="closed" label="Closed to guests" />}
                    </span>
                  </span>
                }
                description={
                  <>
                    <Money amount={rt.base_price} /> a night · {facts}
                    {amenities && <span className="block">{amenities}</span>}
                  </>
                }
                actions={
                  canManage && (
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" icon={<Pencil size={14} aria-hidden />} onClick={() => setTypeDialog({ item: rt })}>
                        Edit type
                      </Button>
                      <Button variant="quiet" size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => setRoomDialog({ item: null, typeId: rt.id })}>
                        Add room
                      </Button>
                    </div>
                  )
                }
              >
                <DataList
                  label={`Rooms in ${rt.name}`}
                  rows={rooms}
                  rowKey={(r) => r.id}
                  onOpen={canManage ? (r) => setRoomDialog({ item: r }) : undefined}
                  openLabel={(r) => `Edit ${r.name}`}
                  empty={{
                    title: 'No rooms in this type yet',
                    body: 'Guests cannot book this type until it has a room.',
                    action: canManage ? <Button variant="secondary" onClick={() => setRoomDialog({ item: null, typeId: rt.id })}>Add a room</Button> : undefined,
                  }}
                  columns={[
                    { key: 'name', header: 'Room', cell: (r) => r.name },
                    { key: 'floor', header: 'Floor', cell: (r) => r.floor || '–' },
                    { key: 'status', header: 'Status', cell: (r) => <Status value={r.is_active ? 'in_use' : 'out_of_use'} label={r.is_active ? 'In use' : 'Out of use'} tone={r.is_active ? 'positive' : 'neutral'} /> },
                  ]}
                  phone={(r) => ({
                    title: r.name,
                    aside: <Status value={r.is_active ? 'in_use' : 'out_of_use'} label={r.is_active ? 'In use' : 'Out of use'} tone={r.is_active ? 'positive' : 'neutral'} />,
                    detail: [r.floor ? `Floor ${r.floor}` : null, r.notes].filter(Boolean).join(' · ') || undefined,
                  })}
                />
              </Panel>
            );
          })}
        </div>
      )}
      {propertyId && (
        <>
          <RoomTypeDialog
            open={!!typeDialog}
            propertyId={propertyId}
            roomType={typeDialog?.item ?? null}
            onClose={() => setTypeDialog(null)}
            onSaved={saved}
            onPhotosChanged={() => void reload()}
          />
          <RoomDialog
            open={!!roomDialog}
            propertyId={propertyId}
            roomTypes={types}
            room={roomDialog?.item ?? null}
            defaultTypeId={roomDialog?.typeId}
            onClose={() => setRoomDialog(null)}
            onSaved={saved}
            onPhotosChanged={() => void reload()}
          />
        </>
      )}
    </div>
  );
}
