import { BadRequestException } from '@nestjs/common';

export interface CsvRecord {
  /** Line in the file where the record starts, counting from 1. */
  line: number;
  cells: string[];
}

const DELIMITERS = [',', ';', '\t'];

/** Excel saves "CSV" as Windows-1252 unless told otherwise, so UTF-8 is tried first and not assumed. */
export function decodeCsv(buffer: Buffer): string {
  if (buffer.subarray(0, 2).toString('latin1') === 'PK') {
    throw new BadRequestException(
      'This is an Excel workbook. In Excel choose File, Save As, CSV, and upload that file.',
    );
  }
  let text: string;
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    text = new TextDecoder('utf-16le').decode(buffer);
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(buffer);
    }
  }
  if (text.includes('\0')) {
    throw new BadRequestException('This file is not a CSV file.');
  }
  return text.replace(/^\uFEFF/, '');
}

function detectDelimiter(text: string): string {
  const counts = new Map(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && counts.has(char))
      counts.set(char, counts.get(char)! + 1);
  }
  return DELIMITERS.reduce((best, d) =>
    counts.get(d)! > counts.get(best)! ? d : best,
  );
}

/** Records with at least one filled cell. */
export function parseCsv(input: string): CsvRecord[] {
  // Excel's own way of naming the delimiter on the first line.
  const hint = /^sep=(.)\r?\n/i.exec(input);
  const text = hint ? input.slice(hint[0].length) : input;
  const delimiter = hint ? hint[1] : detectDelimiter(text);

  const records: CsvRecord[] = [];
  let line = hint ? 2 : 1;
  let startLine = line;
  let cells: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    cells.push(cell.trim());
    cell = '';
  };
  const endRecord = () => {
    endCell();
    if (cells.some((c) => c !== '')) records.push({ line: startLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        if (char === '\n') line++;
        cell += char;
      }
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      startLine = line;
    } else {
      cell += char;
    }
  }
  if (quoted) {
    throw new BadRequestException(
      `The text that starts on line ${startLine} has an opening quote (") without a closing one.`,
    );
  }
  endRecord();
  return records;
}
