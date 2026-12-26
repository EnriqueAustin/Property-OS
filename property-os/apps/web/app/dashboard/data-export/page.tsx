'use client';

import { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, AlertCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

interface ExportTarget {
  key: string;
  label: string;
  description: string;
  path: string;
  filename: string;
  json?: boolean;
}

const TARGETS: ExportTarget[] = [
  { key: 'bookings', label: 'Bookings', description: 'All reservations with dates, status and totals', path: 'export/bookings.csv', filename: 'bookings.csv' },
  { key: 'guests', label: 'Guests', description: 'Guest profiles and contact details', path: 'export/guests.csv', filename: 'guests.csv' },
  { key: 'invoices', label: 'Invoices', description: 'Issued invoices with VAT and totals', path: 'export/invoices.csv', filename: 'invoices.csv' },
  { key: 'payments', label: 'Payments', description: 'Payment records across all providers', path: 'export/payments.csv', filename: 'payments.csv' },
  { key: 'rooms', label: 'Rooms', description: 'Room inventory and configuration', path: 'export/rooms.csv', filename: 'rooms.csv' },
  { key: 'all', label: 'Everything (JSON)', description: 'A single JSON document with every table', path: 'export/all.json', filename: 'export.json', json: true },
];

export default function DataExportPage() {
  const { property } = useAuth();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState('');

  const download = async (target: ExportTarget) => {
    if (!property) return;
    setDownloading(target.key);
    setError('');
    try {
      const res = await fetch(`${API_URL}/properties/${property.id}/${target.path}`, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'propertyos' },
      });
      if (!res.ok) {
        if (res.status === 403) throw new Error('You do not have permission to export this property\'s data.');
        throw new Error(`Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${property.id}-${target.filename}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message || 'Export failed');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Download className="w-6 h-6" /> Data Export
        </h1>
        <p className="text-slate-500 mt-1 text-sm">
          Download all of your property&apos;s data. Useful for backups, accounting, or if you ever
          decide to leave PropertyOS — your data is always yours.
        </p>
      </div>

      <div className="flex items-start gap-2 p-3 mb-6 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm">
        <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5" />
        <span>Exports are restricted to property owners and every download is recorded in your audit log.</span>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 mb-4 rounded-xl bg-red-50 text-red-700 text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      <div className="grid gap-3">
        {TARGETS.map((t) => (
          <div
            key={t.key}
            className="flex items-center justify-between p-4 bg-white rounded-xl border border-slate-200"
          >
            <div className="flex items-center gap-3">
              {t.json ? (
                <FileJson className="w-5 h-5 text-slate-400" />
              ) : (
                <FileSpreadsheet className="w-5 h-5 text-slate-400" />
              )}
              <div>
                <div className="font-medium text-slate-900">{t.label}</div>
                <div className="text-xs text-slate-500">{t.description}</div>
              </div>
            </div>
            <button
              onClick={() => download(t)}
              disabled={downloading === t.key || !property}
              className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition"
            >
              {downloading === t.key ? (
                <span className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              Download
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
