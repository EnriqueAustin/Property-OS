/**
 * CSV helpers for tenant data export.
 *
 * Two concerns are handled here:
 *  - **Quoting**: values containing a comma, double-quote, CR or LF are wrapped
 *    in double quotes with embedded quotes doubled (RFC 4180).
 *  - **Formula injection**: a spreadsheet treats a cell beginning with `=`, `+`,
 *    `-`, `@` (or a leading tab/CR) as a formula. A malicious guest name like
 *    `=HYPERLINK(...)` would then execute when the owner opens the export. Such
 *    values are prefixed with a single quote so the cell is treated as text.
 */

const FORMULA_TRIGGERS = ['=', '+', '-', '@'];

export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';

  let str: string;
  if (value instanceof Date) {
    str = value.toISOString();
  } else if (typeof value === 'object') {
    str = JSON.stringify(value);
  } else {
    str = String(value);
  }

  // Guard against CSV formula / DDE injection.
  const firstChar = str.charAt(0);
  if (
    FORMULA_TRIGGERS.includes(firstChar) ||
    firstChar === '\t' ||
    firstChar === '\r'
  ) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export function csvRow(values: unknown[]): string {
  return values.map(escapeCsvField).join(',') + '\r\n';
}
