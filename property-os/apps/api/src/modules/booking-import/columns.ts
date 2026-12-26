import { BadRequestException } from '@nestjs/common';
import { CsvRecord } from './csv-parser';

export const COLUMNS = [
  'room',
  'check_in',
  'check_out',
  'first_name',
  'last_name',
  'guest_name',
  'email',
  'phone',
  'guests',
  'total',
  'paid',
  'status',
  'source',
  'reference',
  'notes',
] as const;
export type Column = (typeof COLUMNS)[number];

const REQUIRED: Column[] = ['room', 'check_in', 'check_out', 'total'];
const NAME_COLUMNS: Column[] = ['guest_name', 'first_name', 'last_name'];

/** Compared without spaces, case or punctuation. */
const ALIASES: Record<Column, string[]> = {
  room: ['roomname', 'roomno', 'roomnumber', 'unit', 'unitname'],
  check_in: [
    'checkindate',
    'arrival',
    'arrivaldate',
    'arrive',
    'from',
    'startdate',
  ],
  check_out: [
    'checkoutdate',
    'departure',
    'departuredate',
    'depart',
    'to',
    'enddate',
  ],
  first_name: ['guestfirstname', 'givenname'],
  last_name: ['surname', 'guestlastname', 'guestsurname', 'familyname'],
  guest_name: [
    'name',
    'guest',
    'fullname',
    'client',
    'clientname',
    'customer',
    'bookedby',
  ],
  email: ['emailaddress', 'guestemail', 'mail'],
  phone: [
    'phonenumber',
    'telephone',
    'tel',
    'mobile',
    'cell',
    'cellphone',
    'contactnumber',
  ],
  guests: [
    'guestcount',
    'numberofguests',
    'noofguests',
    'pax',
    'people',
    'persons',
  ],
  total: [
    'totalprice',
    'totalamount',
    'amount',
    'price',
    'bookingtotal',
    'grandtotal',
  ],
  paid: ['amountpaid', 'paidamount', 'totalpaid', 'depositpaid', 'payments'],
  status: ['bookingstatus'],
  source: ['bookingsource', 'channel', 'bookedvia'],
  reference: [
    'ref',
    'referencenumber',
    'bookingreference',
    'bookingref',
    'bookingnumber',
    'bookingid',
    'reservationnumber',
    'confirmationnumber',
  ],
  notes: ['note', 'comments', 'comment', 'remarks', 'specialrequests'],
};

const squash = (header: string) =>
  header.toLowerCase().replace(/[^a-z0-9]/g, '');

const LOOKUP = new Map<string, Column>(
  COLUMNS.flatMap((column) =>
    [squash(column), ...ALIASES[column]].map((name) => [name, column] as const),
  ),
);

export type RawRow = {
  line: number;
  /** Has more cells than there are columns, so its values may sit under the wrong names. */
  misaligned: boolean;
} & Record<Column, string>;

export interface NamedRows {
  rows: RawRow[];
  ignoredColumns: string[];
}

function findColumns(header: string[]) {
  const names = header.map(squash);
  const position = new Map<Column, number>();
  const ignoredColumns: string[] = [];
  header.forEach((cell, index) => {
    const column = LOOKUP.get(names[index]);
    // With both "Total" and "Amount" in the file, the exact name is the one meant.
    if (
      !column ||
      (names[index] !== squash(column) && names.includes(squash(column)))
    ) {
      if (cell) ignoredColumns.push(cell.slice(0, 60));
      return;
    }
    const earlier = position.get(column);
    if (earlier !== undefined) {
      throw new BadRequestException(
        `Two columns both look like "${column}" ("${header[earlier]}" and "${cell}"). Rename or remove one.`,
      );
    }
    position.set(column, index);
  });
  return { position, ignoredColumns };
}

/** Reads the header row and gives every other record its named cells ('' when absent). */
export function nameCells(records: CsvRecord[]): NamedRows {
  const [header, ...body] = records;
  if (!header) throw new BadRequestException('The file is empty.');
  const { position, ignoredColumns } = findColumns(header.cells);

  const missing: string[] = REQUIRED.filter((column) => !position.has(column));
  if (!NAME_COLUMNS.some((column) => position.has(column)))
    missing.push('guest_name');
  if (missing.length) {
    throw new BadRequestException(
      `The first row must name the columns. Missing: ${missing.join(', ')}. The template shows the names to use.`,
    );
  }
  if (!body.length)
    throw new BadRequestException('The file has column names but no bookings.');

  const rows = body.map(({ line, cells }) => {
    const misaligned = cells
      .slice(header.cells.length)
      .some((cell) => cell !== '');
    const row = { line, misaligned } as RawRow;
    for (const column of COLUMNS) {
      // Our own exports put a quote before + and = so spreadsheets read them as text.
      row[column] = (cells[position.get(column) ?? -1] ?? '').replace(
        /^'(?=[=+@-])/,
        '',
      );
    }
    return row;
  });
  return { rows, ignoredColumns };
}
