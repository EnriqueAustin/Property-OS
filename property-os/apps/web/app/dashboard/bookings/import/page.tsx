'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Field, Input, LinkButton, Money, Notice, PageHeader, Panel, SkeletonRows } from '../../../components/ui';
import { useAuth } from '../../../lib/auth-context';
import { errorText } from '../../_catalog/use-load';
import { ImportRefused, checkFile, downloadTemplate, importFile } from './import-api';
import type { ImportReport, ImportResult } from './import-api';
import { RowsList } from './rows-list';

const MAX_BYTES = 1024 * 1024;
const bookings = (n: number) => `${n} booking${n === 1 ? '' : 's'}`;

function Preview({ report, fileName, busy, onImport }: { report: ImportReport; fileName: string; busy: boolean; onImport: () => void }) {
  const { ready, withErrors, withWarnings, total, paid } = report.totals;
  return (
    <Panel
      flush
      title="3. Check and import"
      description={withErrors ? 'Fix the problems in your file and choose it again, or leave those bookings out.' : 'Nothing is saved until you import.'}
    >
      <div className="space-y-3 border-b border-border p-4 text-sm md:p-5">
        <p className="break-all text-muted">{fileName}</p>
        <p>
          <strong className="font-semibold">{bookings(ready)} ready</strong>
          {withWarnings > 0 && <> ({withWarnings} worth a second look)</>}
          {withErrors > 0 && <>, {withErrors} with a problem</>}.
          {ready > 0 && <> Ready bookings come to <Money amount={total} />, of which <Money amount={paid} /> is paid.</>}
        </p>
        {report.ignoredColumns.length > 0 && (
          <p className="break-words text-muted">Columns we don&apos;t use: {report.ignoredColumns.join(', ')}.</p>
        )}
        {paid > 0 && <p className="text-muted">Amounts already paid are recorded with today&apos;s date, so they count in today&apos;s takings.</p>}
        {ready > 0 && (
          <Button onClick={onImport} loading={busy}>
            {withErrors ? `Import ${ready} and leave out ${withErrors}` : `Import ${bookings(ready)}`}
          </Button>
        )}
      </div>
      <RowsList rows={report.rows} label="Bookings in the file" />
    </Panel>
  );
}

function Finished({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  return (
    <div className="space-y-5">
      <Notice tone="positive">{bookings(result.imported.length)} imported. No emails were sent.</Notice>
      {result.channelsNeedSync && (
        <Notice tone="attention" action={<LinkButton href="/dashboard/channels/channex" size="sm" variant="secondary">Open Channex</LinkButton>}>
          Your connected booking sites may still show these rooms as free. Open Channex and choose “Send availability and prices”.
        </Notice>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <LinkButton href="/dashboard/calendar">See them on the calendar</LinkButton>
        <Button variant="secondary" onClick={onAgain}>Import another file</Button>
      </div>
      {result.skipped.length > 0 && (
        <Panel flush title={`${bookings(result.skipped.length)} left out`} description="Guests can still book any of these nights that are free. Add missing bookings by hand, or fix the file and import it again.">
          <RowsList rows={result.skipped} label="Bookings left out" />
        </Panel>
      )}
    </div>
  );
}

export default function ImportBookingsPage() {
  const { property, can } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'template' | 'check' | 'import' | null>(null);
  const [error, setError] = useState('');

  const startOver = () => {
    setFile(null);
    setReport(null);
    setResult(null);
    setError('');
  };

  const run = async (what: 'template' | 'check' | 'import', action: (propertyId: string) => Promise<void>) => {
    if (!property) return;
    setBusy(what);
    setError('');
    try {
      await action(property.id);
    } catch (err) {
      if (err instanceof ImportRefused) setReport(err.report);
      setError(errorText(err, 'Something went wrong. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  const choose = (chosen: File | undefined) => {
    if (!chosen) return;
    setReport(null);
    setFile(null);
    setError('');
    if (chosen.size > MAX_BYTES) {
      setError('This file is larger than 1 MB. Split it into smaller files.');
      return;
    }
    void run('check', async (id) => {
      // A copy, so that what is imported is what was checked even if the file is saved again meanwhile.
      const copy = new File([await chosen.arrayBuffer()], chosen.name, { type: 'text/csv' });
      setFile(copy);
      setReport(await checkFile(id, copy));
    });
  };

  const save = () => {
    if (!file || !report) return;
    void run('import', async (id) => {
      setResult(await importFile(id, file, report.totals.withErrors > 0));
      window.scrollTo({ top: 0 });
    });
  };

  const header = (
    <PageHeader
      title="Import bookings"
      description="Bring in the bookings you already have, so those rooms can't be booked twice. Guests are not emailed."
      actions={<LinkButton href="/dashboard/bookings" variant="secondary">Back to bookings</LinkButton>}
    />
  );

  if (!can('bookings:manage') || !can('payments:manage')) {
    return (
      <div className="mx-auto max-w-4xl">
        {header}
        <Notice tone="attention">You need permission to manage both bookings and payments. Ask the owner or manager.</Notice>
      </div>
    );
  }

  if (result) {
    return (
      <div className="mx-auto max-w-4xl">
        {header}
        <Finished result={result} onAgain={startOver} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      {header}
      <div className="space-y-5">
        <Panel title="1. Fill in the template">
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Every booking needs a room, arrival and departure dates, a guest name and a total.</li>
            <li>Room names must match the names under Rooms &amp; rates.</li>
            <li>Write dates as 2027-04-30 or 30/04/2027.</li>
            <li>For bookings from Airbnb, Booking.com or another site, fill in the source, so a connected calendar doesn&apos;t add them again.</li>
            <li>Stays that have already ended are left out.</li>
          </ul>
          <Button
            variant="secondary"
            icon={<Download size={16} aria-hidden />}
            loading={busy === 'template'}
            disabled={busy !== null}
            onClick={() => void run('template', downloadTemplate)}
          >
            Download template
          </Button>
        </Panel>

        <Panel title="2. Choose your file">
          <Field label="CSV file" hint="Up to 1000 bookings. In Excel, choose Save As and then CSV. We check it before anything is saved.">
            <Input
              type="file"
              accept=".csv,text/csv,text/plain"
              disabled={busy !== null}
              // Without this, choosing the same file again after fixing it does nothing.
              onClick={(e) => { e.currentTarget.value = ''; }}
              onChange={(e) => choose(e.target.files?.[0])}
              className="py-1.5 file:mr-3 file:h-8 file:rounded file:border-0 file:bg-primary-soft file:px-3 file:font-medium file:text-primary"
            />
          </Field>
        </Panel>

        {error && <Notice tone="critical">{error}</Notice>}
        {busy === 'check' && <Panel flush title="Checking your file"><SkeletonRows rows={3} /></Panel>}
        {report && <Preview report={report} fileName={file?.name ?? ''} busy={busy === 'import'} onImport={save} />}
      </div>
    </div>
  );
}
