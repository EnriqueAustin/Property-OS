'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Button, EmptyState, ErrorState, Field, Input, LinkButton, Notice, PageHeader, Panel, Select, SkeletonRows, Status } from '../../../components/ui';
import { useAuth } from '../../../lib/auth-context';
import { api } from '../../../lib/api';
import { formatDateTime } from '../../../lib/format';
import { ConfirmDialog } from '../../_catalog/confirm-dialog';
import { useFlash } from '../../_catalog/flash';
import { asList, errorText, useLoad } from '../../_catalog/use-load';
import type { Channel, RoomTypeLite } from '../types';
import { ChannexHistory, type ChannexLog } from './history';

interface ChannexMapping {
  id: string;
  room_type_id: string;
  channex_room_type_id: string | null;
  room_type?: RoomTypeLite;
}

export default function ChannexSetupPage() {
  const { can } = useAuth();
  const canManage = can('channels:manage');
  const { show, notice } = useFlash(6000);
  const { data, error, loading, reload, retry, propertyId } = useLoad(async (id) => {
    const [channels, types] = await Promise.all([
      api.get<Channel[] | { data: Channel[] }>(`/properties/${id}/channels`),
      api.get<RoomTypeLite[] | { data: RoomTypeLite[] }>(`/properties/${id}/room-types`),
    ]);
    return { channels: asList(channels).filter((c) => c.type === 'channex'), types: asList(types) };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logs, setLogs] = useState<ChannexLog[] | null>(null);
  const [logError, setLogError] = useState('');
  const [busy, setBusy] = useState('');
  const [linkId, setLinkId] = useState('');
  const [mapType, setMapType] = useState('');
  const [unmapping, setUnmapping] = useState<ChannexMapping | null>(null);

  const channels = data?.channels ?? [];
  const channel = channels.find((c) => c.id === selectedId) ?? channels[0] ?? null;
  const base = propertyId && channel ? `/properties/${propertyId}/channels/${channel.id}` : '';
  const mappings = (channel?.mappings ?? []) as ChannexMapping[];
  const free = (data?.types ?? []).filter((t) => !mappings.some((m) => m.room_type_id === t.id));
  const linked = !!channel?.channex_property_id;

  const loadLogs = useCallback(async () => {
    if (!base) return;
    try {
      setLogs(asList(await api.get<ChannexLog[] | { data: ChannexLog[] }>(`${base}/channex/logs`)));
      setLogError('');
    } catch (err) {
      setLogError(errorText(err, 'The history did not load.'));
    }
  }, [base]);

  useEffect(() => {
    setLogs(null);
    void loadLogs();
  }, [loadLogs]);

  const run = async (key: string, work: () => Promise<string>, failure: string) => {
    setBusy(key);
    try {
      show(await work());
    } catch (err) {
      show(errorText(err, failure), 'critical');
    } finally {
      setBusy('');
    }
  };

  const createChannel = () =>
    run('create', async () => {
      await api.post(`/properties/${propertyId}/channels`, { type: 'channex', name: 'Channex' });
      await reload();
      return 'Channex connection created. Link a Channex property next.';
    }, 'The Channex connection was not created.');

  const provision = (create: boolean) =>
    run('link', async () => {
      await api.post(`${base}/channex/provision-property`, create ? {} : { channexPropertyId: linkId.trim() });
      setLinkId('');
      await reload();
      return create ? 'A property was created on Channex and linked.' : 'Linked to your Channex property.';
    }, 'The Channex property was not linked.');

  const sendRoomTypes = () =>
    run('provision', async () => {
      const res = await api.post<{ provisioned: number }>(`${base}/channex/provision-mappings`);
      await reload();
      return `${res.provisioned} room ${res.provisioned === 1 ? 'type' : 'types'} sent to Channex.`;
    }, 'The room types were not sent to Channex.');

  const addMapping = () =>
    run('map', async () => {
      await api.post(`${base}/mappings`, { roomTypeId: mapType });
      setMapType('');
      await reload();
      return 'Room type added. Send room types to Channex to finish.';
    }, 'The room type was not added.');

  const removeMapping = async () => {
    if (!unmapping) return;
    await run('unmap', async () => {
      await api.delete(`${base}/mappings/${unmapping.id}`);
      await reload();
      return 'Room type removed.';
    }, 'The room type was not removed.');
    setUnmapping(null);
  };

  const fullSync = () =>
    run('sync', async () => {
      await api.post(`${base}/channex/full-sync`);
      await Promise.all([reload(), loadLogs()]);
      return 'Availability and prices for the next 365 days were sent.';
    }, 'The send failed.');

  const poll = () =>
    run('poll', async () => {
      await api.post(`${base}/channex/poll`);
      await loadLogs();
      return 'Latest bookings fetched from Channex.';
    }, 'Fetching bookings failed.');

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Channex setup"
        description="Channex is a channel manager. Once linked, Property OS can send availability and prices to the sites you connect inside Channex, such as Booking.com and Airbnb, and take their bookings back."
        actions={<LinkButton href="/dashboard/channels" variant="secondary">Back to channels</LinkButton>}
      />
      {notice}
      <Notice tone="info">
        This needs a Channex account key to be set on the Property OS server. Until it is, the steps below fail with a message saying so. You connect Booking.com and Airbnb themselves from your Channex account, not from here.
      </Notice>
      {error && !data ? (
        <Panel><ErrorState message={error} onRetry={retry} /></Panel>
      ) : loading || !data ? (
        <Panel flush><SkeletonRows rows={3} /></Panel>
      ) : !channel ? (
        <Panel>
          <EmptyState
            title="Channex is not set up for this property"
            action={canManage ? <Button loading={busy === 'create'} onClick={createChannel}>Create the Channex connection</Button> : undefined}
          >
            This adds a Channex connection to your channels. Nothing is sent anywhere until you link a Channex property.
          </EmptyState>
        </Panel>
      ) : (
        <>
          {channels.length > 1 && (
            <Field label="Connection">
              <Select value={channel.id} onChange={(e) => setSelectedId(e.target.value)}>
                {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
          {channel.last_sync_error && <Notice tone="critical">The last sync failed: {channel.last_sync_error}</Notice>}
          <Panel
            title="1. Link a Channex property"
            actions={<Status value="linked" label={linked ? 'Linked' : 'Not linked'} tone={linked ? 'positive' : 'attention'} />}
          >
            {linked ? (
              <p className="text-sm">Linked to Channex property <span className="tabular rounded bg-sunken px-1.5 py-0.5">{channel.channex_property_id}</span>.</p>
            ) : canManage ? (
              <div className="space-y-4">
                <Button loading={busy === 'link'} onClick={() => provision(true)}>Create a property on Channex</Button>
                <div className="flex items-end gap-2">
                  <Field label="Or link one you already have" hint="Paste its property ID from Channex." className="flex-1">
                    <Input value={linkId} onChange={(e) => setLinkId(e.target.value)} />
                  </Field>
                  <Button variant="secondary" disabled={!linkId.trim()} loading={busy === 'link'} onClick={() => provision(false)} className="mb-0.5">Link</Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">Not linked yet. Someone who manages channels needs to do this step.</p>
            )}
          </Panel>
          <Panel
            title="2. Room types"
            description="Each room type you link is created on Channex with a rate plan."
            actions={canManage && <Button variant="secondary" size="sm" disabled={!linked || mappings.length === 0} loading={busy === 'provision'} onClick={sendRoomTypes}>Send room types to Channex</Button>}
          >
            {!linked && <p className="mb-3 text-sm text-muted">Link a property first.</p>}
            {mappings.length === 0 ? (
              <p className="text-sm text-muted">No room types added yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {mappings.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-1 pl-4 pr-1">
                    <span>
                      <span className="block text-sm font-medium">{m.room_type?.name ?? (data.types.find((t) => t.id === m.room_type_id)?.name || 'Room type')}</span>
                      <Status value="x" label={m.channex_room_type_id ? 'On Channex' : 'Not on Channex yet'} tone={m.channex_room_type_id ? 'positive' : 'attention'} />
                    </span>
                    {canManage && <Button variant="quiet" size="sm" onClick={() => setUnmapping(m)}>Remove</Button>}
                  </li>
                ))}
              </ul>
            )}
            {canManage && free.length > 0 && (
              <div className="mt-4 flex items-end gap-2">
                <Field label="Add a room type" className="flex-1">
                  <Select value={mapType} onChange={(e) => setMapType(e.target.value)}>
                    <option value="">Choose a room type</option>
                    {free.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </Field>
                <Button disabled={!mapType} loading={busy === 'map'} onClick={addMapping} className="mb-0.5">Add</Button>
              </div>
            )}
          </Panel>
          <Panel title="3. Send and fetch" description={channel.last_sync_at ? `Last synced ${formatDateTime(channel.last_sync_at)}` : 'Nothing has been synced yet.'}>
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button disabled={!canManage || !linked} loading={busy === 'sync'} icon={<RefreshCw size={16} aria-hidden />} onClick={fullSync}>Send availability and prices</Button>
                <Button variant="secondary" disabled={!canManage || !linked} loading={busy === 'poll'} icon={<Download size={16} aria-hidden />} onClick={poll}>Fetch bookings now</Button>
              </div>
              <p className="text-sm text-muted">
                Sending covers the next 365 days. After that, availability is sent again whenever a booking changes, and new bookings arrive from Channex by themselves. Fetching is only a back-up if one seems to be missing.
              </p>
            </div>
          </Panel>
          <ChannexHistory logs={logs} error={logError || undefined} onRetry={() => void loadLogs()} />
        </>
      )}
      <ConfirmDialog
        open={!!unmapping}
        title={`Remove ${unmapping?.room_type?.name ?? 'this room type'}?`}
        confirmLabel="Remove room type"
        busy={busy === 'unmap'}
        onConfirm={removeMapping}
        onClose={() => setUnmapping(null)}
      >
        It stops being sent to Channex from this connection.
      </ConfirmDialog>
    </div>
  );
}
