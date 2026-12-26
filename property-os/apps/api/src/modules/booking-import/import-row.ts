import {
  BookingSource,
  BookingStatus,
} from '../bookings/entities/booking.entity';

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
  email: string | null;
  phone: string | null;
  guests: number;
  total: number | null;
  paid: number | null;
  status: BookingStatus | null;
  source: BookingSource;
  reference: string | null;
  notes: string | null;
  errors: Finding[];
  warnings: Finding[];
}

/** A row as it was read, plus what is needed to check and save it. */
export interface CheckedRow {
  shown: ImportRow;
  firstName: string;
  lastName: string;
  roomId: string | null;
  totalCents: number;
  paidCents: number;
  sourceRef: string | null;
}

export interface ImportReport {
  rows: ImportRow[];
  totals: {
    rows: number;
    ready: number;
    withErrors: number;
    withWarnings: number;
    /** Nights and money of the ready rows only. */
    nights: number;
    total: number;
    paid: number;
  };
  ignoredColumns: string[];
}

export interface ImportResult {
  imported: { line: number; id: string; referenceNumber: string }[];
  skipped: ImportRow[];
  channelsNeedSync: boolean;
}

export const isReady = (row: CheckedRow) => row.shown.errors.length === 0;

export function toReport(
  rows: CheckedRow[],
  ignoredColumns: string[],
): ImportReport {
  const ready = rows.filter(isReady);
  const sum = (pick: (row: CheckedRow) => number) =>
    ready.reduce((acc, row) => acc + pick(row), 0);
  return {
    rows: rows.map((row) => row.shown),
    totals: {
      rows: rows.length,
      ready: ready.length,
      withErrors: rows.length - ready.length,
      withWarnings: ready.filter((row) => row.shown.warnings.length > 0).length,
      nights: sum((row) => row.shown.nights ?? 0),
      total: sum((row) => row.totalCents) / 100,
      paid: sum((row) => row.paidCents) / 100,
    },
    ignoredColumns,
  };
}
