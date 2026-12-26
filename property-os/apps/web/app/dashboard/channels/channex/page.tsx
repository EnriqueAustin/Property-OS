'use client';

import { useEffect, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Trash2,
  Link2,
  Check,
  AlertCircle,
  ArrowRightLeft,
  CloudCog,
  Download,
} from 'lucide-react';
import { useAuth } from '../../../lib/auth-context';
import { api } from '../../../lib/api';

interface RoomType {
  id: string;
  name: string;
  base_price: number;
}

interface ChannelMapping {
  id: string;
  room_type_id: string;
  external_listing_id: string | null;
  external_room_id: string | null;
  channex_room_type_id: string | null;
  channex_rate_plan_id: string | null;
  is_active: boolean;
  room_type?: RoomType;
}

interface Channel {
  id: string;
  type: string;
  name: string;
  status: string;
  channex_property_id: string | null;
  last_sync_at: string | null;
  last_sync_error: string | null;
  mappings: ChannelMapping[];
}

interface SyncLog {
  id: string;
  direction: string;
  status: string;
  bookings_imported: number;
  availability_updates: number;
  conflicts_found: number;
  error_message: string | null;
  duration_ms: number;
  created_at: string;
}

export default function ChannexSetupPage() {
  const { property } = useAuth();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [selected, setSelected] = useState<Channel | null>(null);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [linkId, setLinkId] = useState('');
  const [mapRoomType, setMapRoomType] = useState('');

  const flash = (msg: string) => {
    setMessage(msg);
    setError('');
    setTimeout(() => setMessage(''), 5000);
  };
  const flashError = (err: any, fallback: string) => {
    setError(err?.message || fallback);
    setTimeout(() => setError(''), 6000);
  };

  const fetchChannels = async () => {
    if (!property) return;
    try {
      const res = await api.get<Channel[]>(`/properties/${property.id}/channels`);
      const list = (Array.isArray(res) ? res : []).filter((c) => c.type === 'channex');
      setChannels(list);
      if (selected) {
        const updated = list.find((c) => c.id === selected.id);
        if (updated) setSelected(updated);
      }
    } catch (err: any) {
      flashError(err, 'Failed to load channels');
    }
  };

  const fetchRoomTypes = async () => {
    if (!property) return;
    try {
      const res = await api.get<RoomType[]>(`/properties/${property.id}/room-types`);
      setRoomTypes(Array.isArray(res) ? res : []);
    } catch (err: any) {
      flashError(err, 'Failed to load room types');
    }
  };

  useEffect(() => {
    if (!property) return;
    setLoading(true);
    Promise.all([fetchChannels(), fetchRoomTypes()]).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property]);

  const loadLogs = async (channel: Channel) => {
    if (!property) return;
    try {
      const res = await api.get<SyncLog[]>(
        `/properties/${property.id}/channels/${channel.id}/channex/logs`,
      );
      setSyncLogs(Array.isArray(res) ? res : []);
    } catch (err: any) {
      flashError(err, 'Failed to load sync logs');
    }
  };

  const openChannel = async (channel: Channel) => {
    setSelected(channel);
    await loadLogs(channel);
  };

  const createChannexChannel = async () => {
    if (!property) return;
    setBusy('create');
    try {
      await api.post(`/properties/${property.id}/channels`, {
        type: 'channex',
        name: 'Channex',
      });
      await fetchChannels();
      flash('Channex channel created. Link the Channex property next.');
    } catch (err: any) {
      flashError(err, 'Failed to create Channex channel');
    }
    setBusy('');
  };

  const provisionProperty = async (create: boolean) => {
    if (!property || !selected) return;
    setBusy('link');
    try {
      const res = await api.post<{ channexPropertyId: string; created: boolean }>(
        `/properties/${property.id}/channels/${selected.id}/channex/provision-property`,
        create ? {} : { channexPropertyId: linkId.trim() },
      );
      await fetchChannels();
      flash(
        res.created
          ? `Created Channex property ${res.channexPropertyId}`
          : `Linked Channex property ${res.channexPropertyId}`,
      );
      setLinkId('');
    } catch (err: any) {
      flashError(err, 'Failed to link Channex property');
    }
    setBusy('');
  };

  const provisionMappings = async () => {
    if (!property || !selected) return;
    setBusy('provision');
    try {
      const res = await api.post<{ provisioned: number }>(
        `/properties/${property.id}/channels/${selected.id}/channex/provision-mappings`,
      );
      await fetchChannels();
      flash(`Provisioned ${res.provisioned} room type(s) on Channex`);
    } catch (err: any) {
      flashError(err, 'Failed to provision room types');
    }
    setBusy('');
  };

  const addMapping = async () => {
    if (!property || !selected || !mapRoomType) return;
    setBusy('map');
    try {
      await api.post(
        `/properties/${property.id}/channels/${selected.id}/mappings`,
        { roomTypeId: mapRoomType },
      );
      setMapRoomType('');
      await fetchChannels();
      flash('Room type mapped');
    } catch (err: any) {
      flashError(err, 'Failed to map room type');
    }
    setBusy('');
  };

  const removeMapping = async (mappingId: string) => {
    if (!property || !selected) return;
    try {
      await api.delete(
        `/properties/${property.id}/channels/${selected.id}/mappings/${mappingId}`,
      );
      await fetchChannels();
    } catch (err: any) {
      flashError(err, 'Failed to remove mapping');
    }
  };

  const fullSync = async () => {
    if (!property || !selected) return;
    setBusy('sync');
    try {
      await api.post(`/properties/${property.id}/channels/${selected.id}/channex/full-sync`);
      await fetchChannels();
      await loadLogs(selected);
      flash('Full sync pushed (365 days of availability + rates)');
    } catch (err: any) {
      flashError(err, 'Full sync failed');
    }
    setBusy('');
  };

  const poll = async () => {
    if (!property || !selected) return;
    setBusy('poll');
    try {
      await api.post(`/properties/${property.id}/channels/${selected.id}/channex/poll`);
      await loadLogs(selected);
      flash('Pulled latest bookings from Channex');
    } catch (err: any) {
      flashError(err, 'Poll failed');
    }
    setBusy('');
  };

  const unmappedRoomTypes = roomTypes.filter(
    (rt) => !selected?.mappings?.some((m) => m.room_type_id === rt.id),
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {message && (
        <div className="p-3 rounded-lg bg-accent/10 text-accent text-sm">{message}</div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-danger/10 text-danger text-sm">{error}</div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-primary">Channex Setup</h1>
          <p className="text-sm text-muted mt-1">
            Two-way sync with Booking.com, Airbnb, Expedia and more via the Channex
            channel manager.
          </p>
        </div>
        <a href="/dashboard/channels" className="text-sm text-primary hover:underline">
          Back to channels
        </a>
      </div>

      {channels.length === 0 ? (
        <div className="bg-white rounded-xl border border-border p-8 text-center">
          <CloudCog className="w-12 h-12 text-muted mx-auto mb-3" />
          <h3 className="font-semibold">No Channex channel yet</h3>
          <p className="text-sm text-muted mt-1 mb-4">
            Create a Channex channel to connect OTAs through one integration.
          </p>
          <button
            onClick={createChannexChannel}
            disabled={busy === 'create'}
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {busy === 'create' ? 'Creating...' : 'Create Channex channel'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Channel list */}
          <div className="space-y-3">
            {channels.map((channel) => (
              <button
                key={channel.id}
                onClick={() => openChannel(channel)}
                className={`w-full text-left bg-white rounded-xl border p-4 transition hover:shadow-md ${
                  selected?.id === channel.id ? 'border-primary shadow-md' : 'border-border'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">{channel.name}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      channel.channex_property_id
                        ? 'bg-accent/10 text-accent'
                        : 'bg-warning/10 text-warning'
                    }`}
                  >
                    {channel.channex_property_id ? 'linked' : 'not linked'}
                  </span>
                </div>
                {channel.last_sync_at && (
                  <div className="text-xs text-muted mt-2">
                    Last sync: {new Date(channel.last_sync_at).toLocaleString()}
                  </div>
                )}
                {channel.last_sync_error && (
                  <div className="mt-1 flex items-center gap-1 text-xs text-danger">
                    <AlertCircle className="w-3 h-3" />
                    {channel.last_sync_error}
                  </div>
                )}
              </button>
            ))}
          </div>

          {/* Detail */}
          <div className="lg:col-span-2 space-y-4">
            {selected ? (
              <>
                {/* Step 1: link property */}
                <div className="bg-white rounded-xl border border-border p-4 space-y-3">
                  <h3 className="font-semibold text-sm">1. Channex property</h3>
                  {selected.channex_property_id ? (
                    <div className="flex items-center gap-2 text-sm">
                      <Check className="w-4 h-4 text-accent" />
                      Linked to{' '}
                      <code className="px-1.5 py-0.5 bg-slate-100 rounded text-xs">
                        {selected.channex_property_id}
                      </code>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <button
                        onClick={() => provisionProperty(true)}
                        disabled={busy === 'link'}
                        className="inline-flex items-center gap-2 px-3 py-1.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50"
                      >
                        <CloudCog className="w-4 h-4" />
                        Create new Channex property
                      </button>
                      <div className="text-xs text-muted">or link an existing one:</div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={linkId}
                          onChange={(e) => setLinkId(e.target.value)}
                          placeholder="Channex property_id"
                          className="flex-1 px-2 py-1.5 border border-border rounded text-sm"
                        />
                        <button
                          onClick={() => provisionProperty(false)}
                          disabled={busy === 'link' || !linkId.trim()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-sm font-medium disabled:opacity-50"
                        >
                          <Link2 className="w-4 h-4" />
                          Link
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Step 2: map + provision room types */}
                <div className="bg-white rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm">2. Room types &amp; rate plans</h3>
                    <button
                      onClick={provisionMappings}
                      disabled={busy === 'provision' || !selected.channex_property_id}
                      className="text-xs text-primary hover:underline disabled:opacity-50 disabled:no-underline"
                    >
                      {busy === 'provision' ? 'Provisioning...' : 'Provision on Channex'}
                    </button>
                  </div>

                  {selected.mappings?.length === 0 ? (
                    <p className="text-xs text-muted">No room types mapped yet.</p>
                  ) : (
                    selected.mappings?.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between py-1.5 border-b border-border last:border-0"
                      >
                        <div>
                          <div className="text-sm font-medium">
                            {m.room_type?.name ||
                              roomTypes.find((rt) => rt.id === m.room_type_id)?.name ||
                              'Room type'}
                          </div>
                          <div className="text-[11px] text-muted">
                            {m.channex_room_type_id ? (
                              <span className="text-accent">
                                RT {m.channex_room_type_id.slice(0, 8)} · RP{' '}
                                {m.channex_rate_plan_id?.slice(0, 8) || '—'}
                              </span>
                            ) : (
                              'not provisioned on Channex'
                            )}
                          </div>
                        </div>
                        <button
                          onClick={() => removeMapping(m.id)}
                          className="p-1 rounded hover:bg-danger/10"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-danger" />
                        </button>
                      </div>
                    ))
                  )}

                  {unmappedRoomTypes.length > 0 && (
                    <div className="flex gap-2 pt-2 border-t border-border">
                      <select
                        value={mapRoomType}
                        onChange={(e) => setMapRoomType(e.target.value)}
                        className="flex-1 px-2 py-1.5 border border-border rounded text-sm"
                      >
                        <option value="">Add room type mapping...</option>
                        {unmappedRoomTypes.map((rt) => (
                          <option key={rt.id} value={rt.id}>
                            {rt.name}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={addMapping}
                        disabled={busy === 'map' || !mapRoomType}
                        className="px-3 py-1.5 bg-primary text-white rounded-lg text-sm font-medium disabled:opacity-50"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                {/* Step 3: sync */}
                <div className="bg-white rounded-xl border border-border p-4 space-y-3">
                  <h3 className="font-semibold text-sm">3. Sync</h3>
                  <div className="flex gap-2">
                    <button
                      onClick={fullSync}
                      disabled={busy === 'sync' || !selected.channex_property_id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                      Full sync (365 days)
                    </button>
                    <button
                      onClick={poll}
                      disabled={busy === 'poll' || !selected.channex_property_id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 border border-border rounded-lg text-sm font-medium disabled:opacity-50"
                    >
                      <Download className="w-4 h-4" />
                      Pull bookings
                    </button>
                  </div>
                  <p className="text-[11px] text-muted">
                    Availability is also pushed automatically when bookings change.
                    Incoming bookings arrive via the Channex webhook; &quot;Pull
                    bookings&quot; is a manual fallback.
                  </p>
                </div>

                {/* Sync logs */}
                <div className="bg-white rounded-xl border border-border p-4 space-y-3">
                  <h4 className="font-medium text-sm">Sync history</h4>
                  {syncLogs.length === 0 ? (
                    <p className="text-xs text-muted">No sync history yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {syncLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between py-1.5 border-b border-border last:border-0"
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <ArrowRightLeft className="w-3 h-3 text-muted" />
                              <span className="text-xs font-medium">{log.direction}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  log.status === 'success'
                                    ? 'bg-accent/10 text-accent'
                                    : log.status === 'partial'
                                      ? 'bg-warning/10 text-warning'
                                      : 'bg-danger/10 text-danger'
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                            <div className="text-[10px] text-muted mt-0.5">
                              {log.availability_updates > 0 &&
                                `${log.availability_updates} ARI updates `}
                              {log.bookings_imported > 0 &&
                                `· ${log.bookings_imported} imported `}
                              {log.conflicts_found > 0 &&
                                `· ${log.conflicts_found} conflicts `}
                              · {log.duration_ms}ms
                            </div>
                            {log.error_message && (
                              <div className="text-[10px] text-danger mt-0.5">
                                {log.error_message}
                              </div>
                            )}
                          </div>
                          <div className="text-[10px] text-muted">
                            {new Date(log.created_at).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-white rounded-xl border border-border p-6 text-center">
                <p className="text-sm text-muted">
                  Select a Channex channel to configure it.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
