import type { EntityManager } from 'typeorm';
import { escapeHtml } from '../notifications/templates/html-escape.util';

export interface GuestIdentity {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  id_number?: string | null;
}

export const ERASED = '[erased]';

/** Names given to guests nobody named; replacing them would only damage ordinary text. */
const PLACEHOLDER_NAME =
  /^(guest|unknown|unnamed|walk-?in|airbnb|booking\.com|channel|imported)$/i;

/** Fields of stored JSON that describe the guest or whoever paid for them. */
const PERSONAL_KEY =
  /^(name_first|name_last|first_?name|last_?name|guest_?name|email(_?address)?|cell_number|phone|custom_str\d|item_(name|description)|special_?requests|internal_?notes|dietary_?requirements|vehicle_?registration|cancellation_?reason|reason|notes)$/i;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escapeLikePattern = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const digitsOf = (s: string) => s.replace(/\D/g, '');
const whole = (source: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'giu');

/** The digits that identify a number however it is written: 082…, +2782… or 002782…. */
export function phoneCore(phone?: string | null): string | null {
  const core = digitsOf(phone ?? '').replace(
    /^(?:00)?27(?=\d{9}$)|^0(?=\d{9}$)/,
    '',
  );
  return core.length >= 7 ? core : null;
}

/** Stored email bodies hold the HTML-escaped spelling of a name (O&#39;Brien). */
function spelled(parts: string[]): string {
  return parts
    .map(
      (p) =>
        `(?:${[...new Set([p, escapeHtml(p)])].map(escapeRegex).join('|')})`,
    )
    .join('\\s+');
}

/** `loose` also matches a first or last name on its own. */
function patternsFor(guest: GuestIdentity, loose: boolean): RegExp[] {
  const patterns: RegExp[] = [];
  const email = guest.email?.trim();
  if (email) patterns.push(new RegExp(escapeRegex(email), 'gi'));

  const id = guest.id_number?.replace(/\s/g, '');
  if (id && id.length >= 5)
    patterns.push(whole([...id].map(escapeRegex).join('\\s*')));

  const phone = phoneCore(guest.phone);
  if (phone) {
    const gap = '[\\s().-]*';
    patterns.push(
      new RegExp(
        `(?<!\\d)(?:(?:\\+|00)?27${gap}|0)?${[...phone].join(gap)}(?!\\d)`,
        'g',
      ),
    );
  }

  const first = words(guest.first_name ?? '');
  const last = words(guest.last_name ?? '');
  if (first.length && last.length) {
    patterns.push(whole(`${spelled(first)}\\s+${spelled(last)}`));
    patterns.push(whole(`${spelled(last)},?\\s+${spelled(first)}`));
  }
  if (last.length) {
    patterns.push(
      whole(`(?:mr|mrs|ms|miss|dr|prof|mnr|mev)\\.?\\s+${spelled(last)}`),
    );
  }
  if (loose) {
    for (const name of [last, first]) {
      const text = name.join(' ');
      if (text.length >= 3 && !PLACEHOLDER_NAME.test(text))
        patterns.push(whole(spelled(name)));
    }
  }
  return patterns;
}

/** `about` = the value belongs to one of the guest's own records, so personal fields go whole. */
function scrubValue(
  value: unknown,
  patterns: RegExp[],
  about: boolean,
): unknown {
  if (typeof value === 'string') {
    return patterns.reduce(
      (text, pattern) => text.replace(pattern, ERASED),
      value,
    );
  }
  if (Array.isArray(value))
    return value.map((v) => scrubValue(v, patterns, about));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => {
        const personal =
          about && v !== null && v !== '' && PERSONAL_KEY.test(key);
        return [key, personal ? ERASED : scrubValue(v, patterns, about)];
      }),
    );
  }
  return value;
}

export interface TextTable {
  table: string;
  text?: string[];
  json?: string[];
  /** SQL for "rows of property $1", when the table has no property_id. */
  scope?: string;
  /** SQL for "rows about one of the guest's bookings, $2". */
  about?: string;
}

/**
 * Removes a guest's name, contact details and ID number from text that staff or
 * a provider wrote. Only the matching words go, so the record stays usable.
 */
export async function scrubGuestText(
  tx: Pick<EntityManager, 'query'>,
  tables: TextTable[],
  guest: GuestIdentity & { property_id: string },
  bookingIds: string[],
): Promise<void> {
  const strict = patternsFor(guest, false);
  const loose = patternsFor(guest, true);
  const contains = [guest.email, guest.last_name, guest.id_number]
    .map((v) => v?.trim())
    .filter((v): v is string => !!v)
    .flatMap((v) => [v, escapeHtml(v)])
    .map((v) => `%${escapeLikePattern(v).replace(/\s+/g, '%')}%`);
  const digits = [phoneCore(guest.phone), digitsOf(guest.id_number ?? '')]
    .filter((d): d is string => !!d && d.length >= 7)
    .map((d) => `%${d}%`);

  for (const spec of tables) {
    const { table, text = [], json = [], scope = 'property_id = $1' } = spec;
    const columns = [...text, ...json];
    const content = `concat_ws(' ', ${columns.map((c) => `${c}::text`).join(', ')})`;
    const about = `COALESCE(${spec.about ?? 'NULL::boolean'}, false)`;
    const rows: ({ id: string; about: boolean } & Record<string, unknown>)[] =
      await tx.query(
        `SELECT id, ${columns.join(', ')}, ${about} AS about
         FROM ${table}
        WHERE ${scope}
          AND $2::uuid[] IS NOT NULL
          AND (${about}
            OR ${content} ILIKE ANY($3::text[])
            OR regexp_replace(${content}, '[^0-9]', '', 'g') LIKE ANY($4::text[]))`,
        [guest.property_id, bookingIds, contains, digits],
      );
    for (const row of rows) {
      const changed = columns
        .map((column) => ({
          column,
          before: row[column],
          after: scrubValue(row[column], row.about ? loose : strict, row.about),
        }))
        .filter(
          ({ before, after }) =>
            JSON.stringify(before) !== JSON.stringify(after),
        );
      if (changed.length === 0) continue;
      await tx.query(
        `UPDATE ${table}
            SET ${changed.map(({ column }, i) => `${column} = $${i + 2}`).join(', ')}
          WHERE id = $1`,
        [
          row.id,
          ...changed.map(({ column, after }) =>
            json.includes(column) ? JSON.stringify(after) : after,
          ),
        ],
      );
    }
  }
}
