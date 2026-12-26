import { DataList, Panel, Status } from '../../../components/ui';
import { formatDateTime } from '../../../lib/format';

export interface ChannexLog {
  id: string;
  direction: string;
  status: string;
  bookings_imported: number;
  availability_updates: number;
  conflicts_found: number;
  error_message: string | null;
  created_at: string;
}

const RESULT: Record<string, [string, 'positive' | 'attention' | 'critical']> = {
  success: ['Worked', 'positive'],
  partial: ['Partly worked', 'attention'],
  failed: ['Failed', 'critical'],
};

function what(l: ChannexLog): string {
  return l.direction === 'import' ? 'Bookings from Channex' : 'Availability and prices to Channex';
}

function details(l: ChannexLog): string {
  const parts = [
    l.availability_updates > 0 && `${l.availability_updates} updates sent`,
    l.bookings_imported > 0 && `${l.bookings_imported} bookings received`,
    l.conflicts_found > 0 && `${l.conflicts_found} clashes`,
    l.error_message,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No changes';
}

export function ChannexHistory({ logs, error, onRetry }: { logs: ChannexLog[] | null; error?: string; onRetry: () => void }) {
  return (
    <Panel flush title="History">
      <DataList
        label="Channex history"
        rows={logs && logs.slice(0, 10)}
        rowKey={(l) => l.id}
        error={error}
        onRetry={onRetry}
        empty={{ title: 'Nothing has run yet', body: 'Each send or fetch is listed here, with anything that went wrong.' }}
        columns={[
          { key: 'when', header: 'When', cell: (l) => formatDateTime(l.created_at) },
          { key: 'what', header: 'What', cell: what },
          { key: 'result', header: 'Result', cell: (l) => <Status value={l.status} label={RESULT[l.status]?.[0]} tone={RESULT[l.status]?.[1]} /> },
          { key: 'details', header: 'Details', cell: details },
        ]}
        phone={(l) => ({
          title: what(l),
          aside: <Status value={l.status} label={RESULT[l.status]?.[0]} tone={RESULT[l.status]?.[1]} />,
          detail: `${formatDateTime(l.created_at)} · ${details(l)}`,
        })}
      />
    </Panel>
  );
}
