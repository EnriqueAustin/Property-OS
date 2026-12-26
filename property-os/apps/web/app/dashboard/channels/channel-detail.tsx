'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { Button, DataList, Field, Notice, Panel, Select, Status } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ConfirmDialog } from '../_catalog/confirm-dialog';
import { useFlash } from '../_catalog/flash';
import { asList, errorText } from '../_catalog/use-load';
import { CalendarLinks } from './calendar-links';
import { sourceLabel, STATE, type Channel, type RoomTypeLite, type SyncLog } from './types';

interface Props {
  propertyId: string;
  channel: Channel;
  roomTypes: RoomTypeLite[];
  canManage: boolean;
  onChanged: () => Promise<void>;
  onRemoved: (message: string) => void;
  onClose: () => void;
}

const LOG_RESULT: Record<string, [string, 'positive' | 'attention' | 'critical']> = {
  success: ['Worked', 'positive'],
  partial: ['Partly worked', 'attention'],
  failed: ['Failed', 'critical'],
};

function logSummary(log: SyncLog): string {
  const parts = [
    log.bookings_imported > 0 && `${log.bookings_imported} booking${log.bookings_imported === 1 ? '' : 's'} read in`,
    log.conflicts_found > 0 && `${log.conflicts_found} clash${log.conflicts_found === 1 ? '' : 'es'} found`,
    log.error_message,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No changes';
}

export function ChannelDetail({ propertyId, channel, roomTypes, canManage, onChanged, onRemoved, onClose }: Props) {
  const { show: notify, notice } = useFlash();
  const base = `/properties/${propertyId}/channels/${channel.id}`;
  const [logs, setLogs] = useState<SyncLog[] | null>(null);
  const [logError, setLogError] = useState('');
  const [busy, setBusy] = useState<'' | 'sync' | 'status' | 'link' | 'remove'>('');
  const [roomTypeId, setRoomTypeId] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [unlinking, setUnlinking] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    try {
      setLogs(asList(await api.get<SyncLog[] | { data: SyncLog[] }>(`${base}/logs`)));
      setLogError('');
    } catch (err) {
      setLogError(errorText(err, 'The history did not load.'));
    }
  }, [base]);

  useEffect(() => {
    setLogs(null);
    void loadLogs();
  }, [loadLogs]);

  const run = async (key: typeof busy, work: () => Promise<string>, failure: string) => {
    setBusy(key);
    try {
      const message = await work();
      if (message) notify(message);
    } catch (err) {
      notify(errorText(err, failure), 'critical');
    } finally {
      setBusy('');
    }
  };

  const syncNow = () =>
    run(
      'sync',
      async () => {
        await api.post(`${base}/sync`);
        await Promise.all([onChanged(), loadLogs()]);
        return 'Their calendar was read just now.';
      },
      'The sync failed.',
    );

  const toggle = () =>
    run(
      'status',
      async () => {
        const paused = channel.status !== 'active';
        await api.patch(base, { status: paused ? 'active' : 'paused' });
        await onChanged();
        return paused ? `${channel.name} is working again.` : `${channel.name} is paused. Nothing is read or shared until you resume it.`;
      },
      'The change was not saved.',
    );

  const link = () =>
    run(
      'link',
      async () => {
        await api.post(`${base}/mappings`, { roomTypeId });
        setRoomTypeId('');
        await onChanged();
        return 'Room type linked.';
      },
      'The room type was not linked.',
    );

  const unlink = async () => {
    if (!unlinking) return;
    await run(
      'link',
      async () => {
        await api.delete(`${base}/mappings/${unlinking}`);
        await onChanged();
        return 'Room type unlinked.';
      },
      'The room type was not unlinked.',
    );
    setUnlinking(null);
  };

  const remove = () =>
    run(
      'remove',
      async () => {
        await api.delete(base);
        setConfirmRemove(false);
        onRemoved(`${channel.name} was removed.`);
        return '';
      },
      'It was not removed.',
    );

  const isChannex = channel.type === 'channex';
  const [stateLabel, stateTone] = STATE[channel.status] ?? [channel.status, 'neutral' as const];
  const free = roomTypes.filter((rt) => !channel.mappings.some((m) => m.room_type_id === rt.id));
  const unlinkName = channel.mappings.find((m) => m.id === unlinking)?.room_type?.name ?? 'this room type';

  return (
    <Panel
      title={channel.name}
      description={`${sourceLabel(channel.type)} · read every ${channel.sync_interval_minutes} minutes`}
      actions={<Button variant="quiet" size="sm" icon={<X size={16} aria-hidden />} onClick={onClose}>Close</Button>}
    >
      <div className="space-y-6">
        {notice}
        <div className="flex flex-wrap items-center gap-3">
          <Status value={channel.status} label={stateLabel} tone={stateTone} />
          <span className="text-sm text-muted">
            {channel.last_sync_at ? `Last read ${formatDateTime(channel.last_sync_at)}` : 'Not read yet'}
          </span>
        </div>
        {channel.last_sync_error && <Notice tone="critical">The last read failed: {channel.last_sync_error}</Notice>}

        {canManage && !isChannex && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy === 'sync'} icon={<RefreshCw size={16} aria-hidden />} onClick={syncNow} disabled={!channel.ical_import_url}>
              Read their calendar now
            </Button>
            <Button variant="secondary" loading={busy === 'status'} icon={channel.status === 'active' ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} onClick={toggle}>
              {channel.status === 'active' ? 'Pause' : 'Resume'}
            </Button>
            <Button variant="quiet" className="text-critical" icon={<Trash2 size={16} aria-hidden />} onClick={() => setConfirmRemove(true)}>Remove</Button>
          </div>
        )}

        {isChannex ? (
          <Notice tone="info">This is your Channex connection. Rooms, syncing and bookings are managed on the Channex setup page.</Notice>
        ) : (
          <>
            <section>
              <h3 className="mb-2 text-base font-semibold">Room types on this feed</h3>
              {channel.mappings.length === 0 ? (
                <p className="text-sm text-muted">None yet. Link the room types that are listed on {sourceLabel(channel.type)}, so bookings read in land on the right room.</p>
              ) : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {channel.mappings.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-1 pl-4 pr-1">
                      <span className="text-sm font-medium">{m.room_type?.name ?? roomTypes.find((r) => r.id === m.room_type_id)?.name ?? 'Room type'}</span>
                      {canManage && <Button variant="quiet" size="sm" onClick={() => setUnlinking(m.id)}>Unlink</Button>}
                    </li>
                  ))}
                </ul>
              )}
              {canManage && free.length > 0 && (
                <div className="mt-3 flex items-end gap-2">
                  <Field label="Link a room type" className="flex-1">
                    <Select value={roomTypeId} onChange={(e) => setRoomTypeId(e.target.value)}>
                      <option value="">Choose a room type</option>
                      {free.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
                    </Select>
                  </Field>
                  <Button onClick={link} disabled={!roomTypeId} loading={busy === 'link'} className="mb-0.5">Link</Button>
                </div>
              )}
            </section>
            <section>
              <h3 className="mb-2 text-base font-semibold">Calendar links</h3>
              <CalendarLinks propertyId={propertyId} channel={channel} canManage={canManage} />
            </section>
          </>
        )}

        <section>
          <h3 className="mb-1 text-base font-semibold">History</h3>
          <div className="-mx-4 md:-mx-5">
            <DataList
              label={`History for ${channel.name}`}
              rows={logs && logs.slice(0, 10)}
              rowKey={(l) => l.id}
              error={logError || undefined}
              onRetry={() => void loadLogs()}
              empty={{ title: 'Nothing has run yet', body: 'Each time the feed is read, it is listed here. The latest 10 show.' }}
              columns={[
                { key: 'when', header: 'When', cell: (l) => formatDateTime(l.created_at) },
                { key: 'dir', header: 'What', cell: (l) => (l.direction === 'import' ? 'Read their calendar' : 'Shared ours') },
                { key: 'result', header: 'Result', cell: (l) => <Status value={l.status} label={LOG_RESULT[l.status]?.[0]} tone={LOG_RESULT[l.status]?.[1]} /> },
                { key: 'note', header: 'Details', cell: logSummary },
              ]}
              phone={(l) => ({
                title: l.direction === 'import' ? 'Read their calendar' : 'Shared ours',
                aside: <Status value={l.status} label={LOG_RESULT[l.status]?.[0]} tone={LOG_RESULT[l.status]?.[1]} />,
                detail: `${formatDateTime(l.created_at)} · ${logSummary(l)}`,
              })}
            />
          </div>
        </section>
      </div>
      <ConfirmDialog open={confirmRemove} title={`Remove ${channel.name}?`} confirmLabel="Remove feed" busy={busy === 'remove'} onConfirm={remove} onClose={() => setConfirmRemove(false)}>
        Its room links and history are deleted, and its calendar links stop working.
      </ConfirmDialog>
      <ConfirmDialog open={!!unlinking} title={`Unlink ${unlinkName}?`} confirmLabel="Unlink" busy={busy === 'link'} onConfirm={unlink} onClose={() => setUnlinking(null)}>
        Its calendar link for {channel.name} stops working, and bookings from this feed will no longer land on it.
      </ConfirmDialog>
    </Panel>
  );
}
