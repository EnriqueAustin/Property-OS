'use client';

import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { Button, Dialog, Notice, Panel } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import type { BookingProps } from './types';

interface ExportedData {
  personalData?: unknown;
}

export function DataRights({ booking, token }: BookingProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<ExportedData | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [erased, setErased] = useState(false);
  const [error, setError] = useState('');

  const exportData = async () => {
    setExporting(true);
    setError('');
    try {
      setExported(await guestRequest<ExportedData>('/public/data/export', { method: 'POST', token }));
    } catch (err) {
      setError(errorMessage(err, 'We could not export your data.'));
    }
    setExporting(false);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-data-${booking.referenceNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const erase = async () => {
    setErasing(true);
    setError('');
    try {
      await guestRequest('/public/data/erasure', { method: 'POST', token });
      setErased(true);
      setConfirming(false);
    } catch (err) {
      setError(errorMessage(err, 'We could not process the erasure request.'));
      setConfirming(false);
    }
    setErasing(false);
  };

  return (
    <Panel
      title="Your data rights (POPIA)"
      actions={
        <Button variant="quiet" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </Button>
      }
    >
      {open ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Under the Protection of Personal Information Act (POPIA) you can see, export and ask us to delete your personal data. Read the{' '}
            <a href="/legal/privacy" className="font-medium text-primary underline">
              Privacy Policy
            </a>
            .
          </p>
          <div className="flex flex-col gap-2 min-[420px]:flex-row">
            <Button variant="secondary" className="flex-1" onClick={exportData} loading={exporting} icon={<Download size={16} aria-hidden />}>
              Export my data
            </Button>
            <Button variant="secondary" className="flex-1" disabled={erased} onClick={() => setConfirming(true)} icon={<Trash2 size={16} aria-hidden />}>
              {erased ? 'Data erased' : 'Ask for my data to be erased'}
            </Button>
          </div>
          {error && <Notice tone="critical">{error}</Notice>}
          {erased && <Notice tone="positive">Your personal data has been anonymised.</Notice>}
          {exported && (
            <div className="rounded-md bg-sunken p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium">Your exported data</span>
                <Button variant="quiet" size="sm" onClick={download}>
                  Download JSON
                </Button>
              </div>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-muted">{JSON.stringify(exported.personalData, null, 2)}</pre>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">See, export or delete the personal data we hold about you.</p>
      )}

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Erase your personal data?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep my data
            </Button>
            <Button variant="danger" onClick={erase} loading={erasing}>
              Erase my data
            </Button>
          </>
        }
      >
        <p className="text-sm">
          This permanently anonymises your personal data held by {booking.property.name}. It <strong>cannot be undone</strong>. Active bookings must be cancelled first.
        </p>
      </Dialog>
    </Panel>
  );
}
