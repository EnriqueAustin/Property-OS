import { DataSource } from 'typeorm';

/** Tables that belong to a property only through a parent record. */
const VIA_PARENT: Record<string, string> = {
  properties: 't.id = $1',
  room_amenities:
    't.room_type_id IN (SELECT id FROM room_types WHERE property_id = $1)',
  room_availability:
    't.room_id IN (SELECT id FROM rooms WHERE property_id = $1)',
  channel_mappings:
    't.channel_id IN (SELECT id FROM channels WHERE property_id = $1)',
  sync_logs: 't.channel_id IN (SELECT id FROM channels WHERE property_id = $1)',
  accounting_mappings:
    't.connection_id IN (SELECT id FROM accounting_connections WHERE property_id = $1)',
  accounting_sync_logs:
    't.connection_id IN (SELECT id FROM accounting_connections WHERE property_id = $1)',
  users: 't.id IN (SELECT user_id FROM property_users WHERE property_id = $1)',
  refresh_tokens:
    't.user_id IN (SELECT user_id FROM property_users WHERE property_id = $1)',
  subscriptions:
    't.user_id IN (SELECT user_id FROM property_users WHERE property_id = $1)',
  billing_events: `t.subscription_id IN (SELECT id FROM subscriptions WHERE user_id IN
    (SELECT user_id FROM property_users WHERE property_id = $1))`,
};

const NOT_TENANT_DATA = ['migrations'];

export type Snapshot = Record<string, { rows: number; hash: string }>;

/** Row count and content hash of everything one property owns, table by table. */
export async function createSnapshotter(dataSource: DataSource) {
  const tables: { name: string; scoped: boolean }[] = await dataSource.query(
    `SELECT t.table_name AS name,
            EXISTS (SELECT 1 FROM information_schema.columns c
                    WHERE c.table_schema = 'public' AND c.table_name = t.table_name
                      AND c.column_name = 'property_id') AS scoped
     FROM information_schema.tables t
     WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'`,
  );

  const unknown = tables.filter(
    (t) =>
      !t.scoped && !VIA_PARENT[t.name] && !NOT_TENANT_DATA.includes(t.name),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Say who owns these tables in snapshot.ts: ${unknown.map((t) => t.name).join()}`,
    );
  }

  const sql = tables
    .filter((t) => !NOT_TENANT_DATA.includes(t.name))
    .map(
      ({ name, scoped }) =>
        `SELECT '${name}' AS name, count(*)::int AS rows,
                coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS hash
         FROM "${name}" t WHERE ${scoped ? 't.property_id = $1' : VIA_PARENT[name]}`,
    )
    .join(' UNION ALL ');

  return async (propertyId: string): Promise<Snapshot> => {
    const rows: { name: string; rows: number; hash: string }[] =
      await dataSource.query(sql, [propertyId]);
    return Object.fromEntries(
      rows.map(({ name, rows: count, hash }) => [name, { rows: count, hash }]),
    );
  };
}
