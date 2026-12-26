'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataList, Field, Input, PageHeader, Panel, Status } from '../../components/ui';
import { formatDate } from '../../lib/format';
import { errorText } from '../../dashboard/_catalog/use-load';
import { plural } from '../../dashboard/_catalog/text';
import { adminApi, type TenantRow } from '../lib/admin-api';

const name = (t: TenantRow) => `${t.firstName} ${t.lastName}`.trim() || t.email;
const state = (t: TenantRow) =>
  t.suspendedAt ? <Status value="suspended" label="Suspended" tone="critical" /> : <Status value={t.status ?? 'none'} label={t.status ? t.status.replace('_', ' ') : 'No plan'} tone="neutral" />;

export default function TenantsPage() {
  const [rows, setRows] = useState<TenantRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async (term: string, pageNum: number) => {
    try {
      const res = await adminApi.tenants({ search: term, page: pageNum, limit: 25 });
      setRows(res.data);
      setTotalPages(res.meta.totalPages || 1);
      setError('');
    } catch (e) {
      setError(errorText(e, 'Customers did not load.'));
    }
  }, []);

  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => void load(search, page), 250);
    return () => clearTimeout(t);
  }, [search, page, attempt, load]);

  return (
    <div>
      <PageHeader title="Customers" description="Every account on the platform. Open one to see their properties and plan." />
      <Field label="Search" className="mb-4 sm:max-w-sm" hint="By email, name or property.">
        <Input type="search" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
      </Field>
      <Panel flush>
        <DataList
          label="Customers"
          rows={rows}
          error={error}
          onRetry={() => setAttempt((n) => n + 1)}
          rowKey={(t) => t.id}
          href={(t) => `/admin/tenants/${t.id}`}
          openLabel={(t) => `Open ${name(t)}`}
          columns={[
            { key: 'who', header: 'Owner', cell: (t) => <span>{name(t)}<span className="block text-sm font-normal text-muted">{t.email}</span></span> },
            { key: 'props', header: 'Properties', align: 'right', cell: (t) => t.propertiesCount },
            { key: 'rooms', header: 'Rooms', align: 'right', cell: (t) => t.roomsCount },
            { key: 'plan', header: 'Plan', cell: (t) => t.plan ?? '–' },
            { key: 'state', header: 'Status', cell: state },
            { key: 'joined', header: 'Joined', cell: (t) => formatDate(t.createdAt.slice(0, 10)), wideOnly: true },
          ]}
          phone={(t) => ({
            title: name(t),
            aside: state(t),
            detail: `${t.email} · ${plural(t.propertiesCount, 'property', 'properties')}, ${plural(t.roomsCount, 'room')}${t.plan ? ` · ${t.plan}` : ''}`,
          })}
          empty={{ title: 'No customers found', body: search ? 'Nobody matches that search.' : 'Accounts appear here once people sign up.' }}
        />
      </Panel>
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3 text-sm">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-muted">Page {page} of {totalPages}</span>
          <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
