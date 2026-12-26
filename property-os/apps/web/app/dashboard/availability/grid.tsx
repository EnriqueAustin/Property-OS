import type { AvailabilityRoom } from './types';

const CELL: Record<string, [string, string, string]> = {
  available: ['bg-positive-soft text-positive', '', 'open'],
  booked: ['bg-info-soft text-info', 'B', 'booked'],
  blocked: ['bg-sunken text-muted', '×', 'closed'],
  maintenance: ['bg-sunken text-muted', '×', 'closed for maintenance'],
};

/** The coming nights at a glance. Read-only; the form above changes them. */
export function NightsGrid({ rooms, dates }: { rooms: AvailabilityRoom[]; dates: string[] }) {
  return (
    <div className="space-y-4 p-4 md:p-5">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" aria-label="Key">
        <li><span className="mr-1.5 inline-block size-3 rounded-sm bg-positive-soft align-middle" />Open</li>
        <li><span className="mr-1.5 inline-block size-3 rounded-sm bg-info-soft align-middle" />Booked (B)</li>
        <li><span className="mr-1.5 inline-block size-3 rounded-sm bg-sunken align-middle" />Closed (×)</li>
      </ul>
      <div className="max-w-xl space-y-3">
        <div className="flex gap-0.5 text-center text-xs text-muted" aria-hidden>
          {dates.map((d) => (
            <span key={d} className="tabular flex-1">{Number(d.slice(8))}</span>
          ))}
        </div>
        {rooms.map((room) => {
          const byDate = new Map(room.days.map((d) => [d.date.slice(0, 10), d.status]));
          return (
            <div key={room.id}>
              <p className="mb-1 text-sm font-medium">
                {room.name} <span className="font-normal text-muted">{room.room_type?.name}</span>
              </p>
              <ul className="flex gap-0.5">
                {dates.map((d) => {
                  const status = byDate.get(d) ?? 'available';
                  const [style, mark, word] = CELL[status] ?? CELL.available!;
                  return (
                    <li key={d} aria-label={`${d}: ${word}`} className={`grid h-8 flex-1 place-items-center rounded-sm text-xs font-medium ${style}`}>
                      {mark}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
