import { api, ApiError } from '../../../lib/api';
import { API_URL } from '../../../lib/api-url';

export interface Finding {
  code: string;
  message: string;
}

export interface ImportRow {
  line: number;
  room: string;
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  guestName: string;
  guests: number;
  total: number | null;
  paid: number | null;
  status: string | null;
  source: string;
  errors: Finding[];
  warnings: Finding[];
}

export interface ImportReport {
  rows: ImportRow[];
  totals: { rows: number; ready: number; withErrors: number; withWarnings: number; nights: number; total: number; paid: number };
  ignoredColumns: string[];
}

export interface ImportResult {
  imported: { line: number; id: string; referenceNumber: string }[];
  skipped: ImportRow[];
  channelsNeedSync: boolean;
}

export class ImportRefused extends Error {
  constructor(
    message: string,
    readonly report: ImportReport,
  ) {
    super(message);
  }
}

/** Files can't go through `api`, which sends JSON; it is only used to renew a session that has run out. */
async function send(propertyId: string, path: string, init: RequestInit = {}): Promise<Response> {
  const attempt = async () => {
    try {
      return await fetch(`${API_URL}/properties/${propertyId}/bookings/import${path}`, {
        ...init,
        credentials: 'include',
        headers: { 'X-Requested-With': 'propertyos' },
      });
    } catch {
      throw new ApiError("We can't reach the server. Check your connection and try again.", 0);
    }
  };
  let res = await attempt();
  if (res.status === 401) {
    await api.get(`/properties/${propertyId}/my-permissions`);
    res = await attempt();
  }
  if (res.ok) return res;
  if (res.status === 413) throw new ApiError('This file is larger than 1 MB. Split it into smaller files.', 413);
  const body = await res.json().catch(() => null);
  const message: string = body?.error?.message ?? 'Something went wrong. Try again.';
  if (body?.data?.rows) throw new ImportRefused(message, body.data as ImportReport);
  throw new ApiError(message, res.status);
}

async function sendFile<T>(propertyId: string, path: string, file: File, fields: Record<string, string> = {}): Promise<T> {
  const body = new FormData();
  // Text fields go first: the server reads the form in order.
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  body.append('file', file);
  const res = await send(propertyId, path, { method: 'POST', body });
  return (await res.json()).data as T;
}

export const checkFile = (propertyId: string, file: File) => sendFile<ImportReport>(propertyId, '/preview', file);

export const importFile = (propertyId: string, file: File, skipErrors: boolean) =>
  sendFile<ImportResult>(propertyId, '', file, { skipErrors: String(skipErrors) });

export async function downloadTemplate(propertyId: string): Promise<void> {
  const res = await send(propertyId, '/template.csv');
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'bookings-to-import.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
