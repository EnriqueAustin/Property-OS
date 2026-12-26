import { readdirSync, readFileSync } from 'fs';
import { join, sep } from 'path';

/**
 * The API compiles with target ES2023, so an undecorated DTO field such as
 * `propertyId: string;` becomes an own property (undefined) on every instance.
 * The global ValidationPipe runs with forbidNonWhitelisted, which then rejects
 * the request with "property X should not exist" even though the client never
 * sent X. This broke channel creation (UAT T05-F1). Every DTO field therefore
 * needs a class-validator decorator (use @IsOptional() for server-filled ones,
 * or better, keep server-filled values out of the DTO entirely).
 */
describe('DTO fields are all decorated', () => {
  it('has no undecorated fields in any dto/ class', () => {
    const root = join(__dirname, '..');
    const files = (readdirSync(root, { recursive: true }) as string[])
      .map((f) => join(root, f).split(sep).join('/'))
      .filter((f) => f.includes('/dto/') && f.endsWith('.ts') && !f.endsWith('.spec.ts'));

    const offenders: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      let inClass = false;
      lines.forEach((line, i) => {
        if (/^export class /.test(line)) inClass = true;
        if (!inClass || !/^  [a-zA-Z_]+[?!]?\s*:\s*[^=()]+;\s*$/.test(line)) return;
        let j = i - 1;
        while (j >= 0 && lines[j].trim() === '') j--;
        const prev = (lines[j] || '').trim();
        if (!(prev.startsWith('@') || prev.endsWith(')') || prev.endsWith('*/'))) {
          offenders.push(`${file}:${i + 1} ${line.trim()}`);
        }
      });
    }

    expect(files.length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
