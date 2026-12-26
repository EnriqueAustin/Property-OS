'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminApi, type TenantRow } from '../lib/admin-api';

export default function TenantsPage() {
  const [rows, setRows] = useState<TenantRow[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (searchTerm: string, pageNum: number) => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.tenants({ search: searchTerm, page: pageNum, limit: 25 });
      setRows(res.data);
      setTotalPages(res.meta.totalPages || 1);
    } catch (e: any) {
      setError(e.message || 'Failed to load tenants');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(search, page), 250);
    return () => clearTimeout(t);
  }, [search, page, load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-primary">Tenants</h1>
        <input
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Search email, name or property…"
          className="px-3 py-2 rounded-lg border border-border bg-surface text-sm w-64"
        />
      </div>

      {error && <p className="text-danger text-sm">{error}</p>}

      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-primary/5 text-muted">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Owner</th>
              <th className="text-left px-4 py-2 font-medium">Properties</th>
              <th className="text-left px-4 py-2 font-medium">Rooms</th>
              <th className="text-left px-4 py-2 font-medium">Plan</th>
              <th className="text-left px-4 py-2 font-medium">Status</th>
              <th className="text-left px-4 py-2 font-medium">Joined</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted">
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted">
                  No tenants found.
                </td>
              </tr>
            ) : (
              rows.map((t) => (
                <tr key={t.id} className="border-t border-border hover:bg-primary/5">
                  <td className="px-4 py-2">
                    <Link href={`/admin/tenants/${t.id}`} className="text-primary hover:underline">
                      {t.firstName} {t.lastName}
                    </Link>
                    <div className="text-xs text-muted">{t.email}</div>
                  </td>
                  <td className="px-4 py-2">{t.propertiesCount}</td>
                  <td className="px-4 py-2">{t.roomsCount}</td>
                  <td className="px-4 py-2">{t.plan ?? '—'}</td>
                  <td className="px-4 py-2">
                    {t.suspendedAt ? (
                      <span className="text-danger">suspended</span>
                    ) : (
                      <span>{t.status ?? '—'}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-muted">
                    {new Date(t.createdAt).toLocaleDateString('en-ZA')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm">
        <button
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="px-3 py-1 rounded-md border border-border disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-muted">
          Page {page} of {totalPages}
        </span>
        <button
          disabled={page >= totalPages}
          onClick={() => setPage((p) => p + 1)}
          className="px-3 py-1 rounded-md border border-border disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
