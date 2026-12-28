import { addDays } from '../../common/dates';
import { escapeCsvField } from '../data-export/csv.util';
import { Column } from './columns';

export const EXAMPLE_REFERENCE = 'EXAMPLE';

/** Semicolons, because Excel with South African settings puts a comma file into one column. */
const row = (values: string[]) =>
  values
    .map((value) => {
      const cell = escapeCsvField(value);
      return cell.includes(';') && !cell.startsWith('"') ? `"${cell}"` : cell;
    })
    .join(';') + '\r\n';

export function templateCsv(
  roomName: string | undefined,
  today: string,
): string {
  const example: [Column, string][] = [
    ['room', roomName ?? 'Room name'],
    ['check_in', addDays(today, 30)],
    ['check_out', addDays(today, 32)],
    ['first_name', 'Thandi'],
    ['last_name', 'Example'],
    ['email', 'thandi@example.com'],
    ['phone', '082 000 0000'],
    ['guests', '2'],
    ['total', '2400'],
    ['paid', '1200'],
    ['status', 'confirmed'],
    ['source', 'phone'],
    ['reference', EXAMPLE_REFERENCE],
    ['notes', 'Delete this example row'],
  ];
  return `\uFEFF${row(example.map(([column]) => column))}${row(example.map(([, value]) => value))}`;
}
