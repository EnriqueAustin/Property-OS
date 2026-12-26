import { Button, Status } from '../../components/ui';
import { STATUS, typeLabel, type HKTask } from './types';

interface Props {
  task: HKTask;
  canAct: boolean;
  busy: boolean;
  onAdvance: (task: HKTask) => void;
  onSkip: (task: HKTask) => void;
  onDetails: (task: HKTask) => void;
}

export function TaskCard({ task, canAct, busy, onAdvance, onSkip, onDetails }: Props) {
  const [statusLabel, statusTone] = STATUS[task.status] ?? [task.status, 'neutral' as const];
  const open = task.status === 'pending' || task.status === 'in_progress';
  const where = task.room?.name ?? task.title;

  return (
    <li className="px-4 py-4 md:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={open ? 'text-lg font-semibold' : 'text-lg font-semibold text-muted'}>{where}</p>
          <p className="text-sm text-muted">
            {!task.room || task.task_type === 'checkout_clean' || task.task_type === 'checkin_prep' ? typeLabel(task.task_type) : `${typeLabel(task.task_type)}: ${task.title}`}
          </p>
        </div>
        <Status value={task.status} label={statusLabel} tone={statusTone} />
      </div>

      {(task.priority === 'urgent' || task.priority === 'high' || task.blocks_room || task.assigned_to) && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          {task.priority === 'urgent' && <Status value="urgent" label="Urgent" tone="critical" />}
          {task.priority === 'high' && <Status value="high" label="High priority" tone="attention" />}
          {task.blocks_room && <Status value="blocked" label="Room blocked" tone="critical" />}
          {task.assigned_to && <span className="text-muted">For {task.assigned_to}</span>}
        </p>
      )}
      {task.notes && <p className="mt-2 text-sm">{task.notes}</p>}

      <div className="mt-3 flex gap-2">
        {canAct && open && (
          <Button
            loading={busy}
            onClick={() => onAdvance(task)}
            className="min-h-14 flex-1 text-base"
            aria-label={`${task.status === 'pending' ? 'Start' : 'Mark done'}: ${where}`}
          >
            {task.status === 'pending' ? 'Start' : 'Mark done'}
          </Button>
        )}
        {canAct && open && task.status === 'pending' && (
          <Button variant="secondary" disabled={busy} onClick={() => onSkip(task)} aria-label={`Skip ${where}`}>Skip</Button>
        )}
        <Button variant="quiet" onClick={() => onDetails(task)} aria-label={`Details for ${where}`} className={open && canAct ? '' : 'flex-1'}>Details</Button>
      </div>
    </li>
  );
}
