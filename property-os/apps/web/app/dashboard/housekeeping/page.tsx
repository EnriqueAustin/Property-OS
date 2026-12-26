'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, DataList, EmptyState, ErrorState, Money, Notice, PageHeader, Panel, SkeletonRows, Status } from '../../components/ui';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';
import { addDays, todayYmd } from '../../lib/dates';
import { formatDate } from '../../lib/format';
import { TaskCard } from './task-card';
import { EditTaskDialog, NewTaskDialog } from './task-dialogs';
import { STATUS, byNeed, isOpen, typeLabel, type HKTask, type RoomRow, type StaffMember } from './types';

type Tab = 'tasks' | 'rooms' | 'repairs';

interface Performance {
  staffPerformance: { staff: string; totalCompleted: number; avgMinutes: number | null }[];
}

interface MaintenanceSummary {
  totalMaintenanceCost: number;
}

const ROOM_STATE = {
  ready: ['Ready', 'positive'],
  dirty: ['Needs cleaning', 'attention'],
  cleaning: ['Being cleaned', 'info'],
  blocked: ['Off sale', 'critical'],
} as const;

function dayWords(ymd: string) {
  const today = todayYmd();
  if (ymd === today) return `Today, ${formatDate(ymd)}`;
  if (ymd === addDays(today, 1)) return `Tomorrow, ${formatDate(ymd)}`;
  if (ymd === addDays(today, -1)) return `Yesterday, ${formatDate(ymd)}`;
  return formatDate(ymd);
}

export default function HousekeepingPage() {
  const { property, user, can } = useAuth();
  const propertyId = property?.id;
  const canAct = can('housekeeping:manage');
  const isManager = can('staff:view');
  const canSeeRooms = can('inventory:view');

  const [tab, setTab] = useState<Tab>('tasks');
  const [date, setDate] = useState(todayYmd);
  const [tasks, setTasks] = useState<HKTask[] | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [perf, setPerf] = useState<Performance | null>(null);
  const [repairCost, setRepairCost] = useState<number | null>(null);
  const [repairs, setRepairs] = useState<HKTask[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<HKTask | null>(null);
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setError('');
    try {
      setTasks(await api.get<HKTask[]>(`/properties/${propertyId}/housekeeping?date=${date}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Today's rooms didn't load.");
    }
  }, [propertyId, date]);

  useEffect(() => { setTasks(null); void load(); }, [load]);

  useEffect(() => {
    if (!propertyId || !isManager) return;
    api.get<StaffMember[]>(`/properties/${propertyId}/staff`).then((s) => setStaff(Array.isArray(s) ? s : [])).catch(() => setStaff([]));
    api.get<Performance>(`/properties/${propertyId}/housekeeping/performance`).then(setPerf).catch(() => setPerf(null));
  }, [propertyId, isManager]);

  useEffect(() => {
    if (!propertyId || tab !== 'rooms' || !canSeeRooms || rooms) return;
    api.get<RoomRow[]>(`/properties/${propertyId}/rooms`).then((r) => setRooms(Array.isArray(r) ? r : [])).catch(() => setRooms([]));
  }, [propertyId, tab, canSeeRooms, rooms]);

  useEffect(() => {
    if (!propertyId || tab !== 'repairs') return;
    setRepairs(null);
    api.get<HKTask[]>(`/properties/${propertyId}/housekeeping`).then((all) => setRepairs((Array.isArray(all) ? all : []).filter((t) => t.task_type === 'maintenance'))).catch(() => setRepairs([]));
    api.get<MaintenanceSummary>(`/properties/${propertyId}/housekeeping/maintenance-summary`).then((m) => setRepairCost(m.totalMaintenanceCost)).catch(() => setRepairCost(null));
  }, [propertyId, tab, saved]);

  const mine = user ? `${user.firstName} ${user.lastName}` : '';
  const hasMine = (tasks ?? []).some((t) => t.assigned_to === mine);
  const shown = useMemo(() => (tasks ?? []).filter((t) => !onlyMine || t.assigned_to === mine).sort(byNeed), [tasks, onlyMine, mine]);
  const todo = shown.filter((t) => t.status === 'pending').length;
  const going = shown.filter((t) => t.status === 'in_progress').length;
  const done = shown.filter((t) => t.status === 'completed' || t.status === 'inspected').length;

  const patch = async (task: HKTask, body: Record<string, unknown>) => {
    if (!propertyId) return;
    setBusyId(task.id);
    setActionError('');
    try {
      await api.patch(`/properties/${propertyId}/housekeeping/${task.id}`, body);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "That didn't save. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const advance = (t: HKTask) => patch(t, { status: t.status === 'pending' ? 'in_progress' : 'completed' });
  const skip = (t: HKTask) => patch(t, { status: 'skipped' });
  const afterSave = (message: string) => {
    setAdding(false);
    setEditing(null);
    setSaved(message);
    void load();
  };

  const roomRows = useMemo(
    () =>
      (rooms ?? []).map((room) => {
        const list = (tasks ?? []).filter((t) => t.room?.id === room.id && t.status !== 'skipped');
        const blocked = list.some((t) => t.task_type === 'maintenance' && t.blocks_room && t.status !== 'completed' && t.status !== 'inspected');
        const state: keyof typeof ROOM_STATE = blocked ? 'blocked' : list.some((t) => t.status === 'in_progress') ? 'cleaning' : list.some((t) => t.status === 'pending') ? 'dirty' : 'ready';
        return { room, state, next: list.find(isOpen) };
      }),
    [rooms, tasks],
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Housekeeping"
        description={dayWords(date)}
        actions={canAct && <Button onClick={() => setAdding(true)} icon={<Plus size={16} aria-hidden />}>Add task</Button>}
      />

      {saved && <Notice tone="positive" action={<Button size="sm" variant="quiet" onClick={() => setSaved('')}>Dismiss</Button>}>{saved}</Notice>}

      <nav aria-label="Housekeeping sections" className="flex gap-1 border-b border-border">
        {([['tasks', 'Today'], ['rooms', 'Rooms'], ['repairs', 'Repairs']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => setTab(key)}
            className={`min-h-11 border-b-2 px-4 text-sm font-medium ${tab === key ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'tasks' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setDate(addDays(date, -1))} aria-label="Day before">Earlier</Button>
            <Button size="sm" variant={date === todayYmd() ? 'primary' : 'secondary'} onClick={() => setDate(todayYmd())}>Today</Button>
            <Button size="sm" variant="secondary" onClick={() => setDate(addDays(date, 1))} aria-label="Day after">Later</Button>
            {hasMine && (
              <Button size="sm" variant={onlyMine ? 'primary' : 'secondary'} aria-pressed={onlyMine} onClick={() => setOnlyMine(!onlyMine)}>
                Only mine
              </Button>
            )}
          </div>

          {actionError && <Notice tone="critical">{actionError}</Notice>}

          <section className="rounded-lg border border-border bg-surface" aria-label="Rooms to do">
            {error ? (
              <ErrorState message={error} onRetry={load} />
            ) : !tasks ? (
              <SkeletonRows />
            ) : shown.length === 0 ? (
              <EmptyState title="Nothing to do on this day" action={canAct ? <Button variant="secondary" onClick={() => setAdding(true)}>Add a task</Button> : undefined}>
                Rooms to clean appear here on the day guests check out.
              </EmptyState>
            ) : (
              <>
                <p className="border-b border-border px-4 py-3 text-sm md:px-5">
                  {todo} to do{going > 0 && `, ${going} in progress`}, {done} done.
                </p>
                <ul className="divide-y divide-border">
                  {shown.map((t) => (
                    <TaskCard key={t.id} task={t} canAct={canAct} busy={busyId === t.id} onAdvance={advance} onSkip={skip} onDetails={setEditing} />
                  ))}
                </ul>
              </>
            )}
          </section>

          {isManager && perf && perf.staffPerformance.length > 0 && (
            <Panel flush title="Who cleaned most" description="Tasks finished in the last 30 days. Average is the time from creating a task to finishing it.">
              <DataList
                label="Staff performance"
                rows={perf.staffPerformance}
                rowKey={(s) => s.staff}
                columns={[
                  { key: 'n', header: 'Staff member', cell: (s) => s.staff },
                  { key: 'c', header: 'Tasks finished', align: 'right', cell: (s) => s.totalCompleted },
                  { key: 'a', header: 'Average time', align: 'right', cell: (s) => (s.avgMinutes != null ? `${s.avgMinutes} min` : '–') },
                ]}
                phone={(s) => ({ title: s.staff, aside: `${s.totalCompleted} done`, detail: s.avgMinutes != null ? `Average ${s.avgMinutes} min` : undefined })}
                empty={{ title: 'No finished tasks yet' }}
              />
            </Panel>
          )}
        </>
      )}

      {tab === 'rooms' && (
        <Panel flush title="Every room" description={`Where each room stands, ${dayWords(date).toLowerCase()}.`}>
          {!canSeeRooms ? (
            <EmptyState title="Room list not available">Your role cannot see the full room list. Use Today to see your jobs.</EmptyState>
          ) : (
            <DataList
              label="Rooms"
              rows={rooms ? roomRows : null}
              rowKey={(r) => r.room.id}
              columns={[
                { key: 'n', header: 'Room', cell: (r) => r.room.name },
                { key: 't', header: 'Type', cell: (r) => r.room.room_type?.name ?? '–' },
                { key: 's', header: 'Now', cell: (r) => <Status value={r.state} label={ROOM_STATE[r.state][0]} tone={ROOM_STATE[r.state][1]} /> },
                { key: 'x', header: 'Next job', cell: (r) => (r.next ? `${typeLabel(r.next.task_type)}${r.next.assigned_to ? `, ${r.next.assigned_to}` : ''}` : '–') },
              ]}
              phone={(r) => ({
                title: r.room.name,
                aside: <Status value={r.state} label={ROOM_STATE[r.state][0]} tone={ROOM_STATE[r.state][1]} />,
                detail: r.next ? `${typeLabel(r.next.task_type)}${r.next.assigned_to ? `, ${r.next.assigned_to}` : ''}` : r.room.room_type?.name,
              })}
              empty={{ title: 'No rooms yet', body: 'Add rooms on the Rooms page first.' }}
            />
          )}
        </Panel>
      )}

      {tab === 'repairs' && (
        <Panel
          flush
          title="Repairs and maintenance"
          description={repairCost != null ? <>Spent on repairs so far: <Money amount={repairCost} />. Open a job to update it.</> : 'Open a job to update it.'}
        >
          <DataList
            label="Repairs"
            rows={repairs}
            rowKey={(t) => t.id}
            onOpen={canAct ? setEditing : undefined}
            openLabel={(t) => `Open repair: ${t.title}`}
            columns={[
              { key: 't', header: 'Job', cell: (t) => t.title },
              { key: 'r', header: 'Room', cell: (t) => t.room?.name ?? '–' },
              { key: 'v', header: 'Who', cell: (t) => t.vendor ?? '–' },
              { key: 's', header: 'Status', cell: (t) => <Status value={t.status} label={STATUS[t.status]?.[0]} tone={STATUS[t.status]?.[1]} /> },
              { key: 'c', header: 'Cost', align: 'right', cell: (t) => <Money amount={t.actual_cost ?? t.estimated_cost} /> },
            ]}
            phone={(t) => ({
              title: t.title,
              aside: <Money amount={t.actual_cost ?? t.estimated_cost} />,
              detail: (
                <>
                  <Status value={t.status} label={STATUS[t.status]?.[0]} tone={STATUS[t.status]?.[1]} /> {t.room?.name}{t.vendor ? ` · ${t.vendor}` : ''}{t.blocks_room ? ' · room off sale' : ''}
                </>
              ),
            })}
            empty={{ title: 'No repairs logged', body: 'Add a task and choose "Repair" to track a fix, who is doing it and what it cost.' }}
          />
        </Panel>
      )}

      {propertyId && (
        <>
          <NewTaskDialog open={adding} propertyId={propertyId} staff={isManager ? staff ?? [] : null} onClose={() => setAdding(false)} onSaved={() => afterSave('Task added.')} />
          <EditTaskDialog task={editing} propertyId={propertyId} staff={isManager ? staff ?? [] : null} onClose={() => setEditing(null)} onSaved={() => afterSave('Task saved.')} />
        </>
      )}
    </div>
  );
}
