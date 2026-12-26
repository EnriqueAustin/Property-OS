'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Mail, Pencil, Phone } from 'lucide-react';
import { Button, Dialog, ErrorState, Field, LinkButton, Money, Notice, PageHeader, Panel, Skeleton, Status, Textarea } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth-context';
import { formatDate, formatDateTime } from '../../../lib/format';
import { nightsBetween } from '../../../lib/dates';
import { EnquiryFormDialog } from '../enquiry-form-dialog';
import { channelLabel, errorText } from '../types';
import type { EnquiryDetail } from '../types';
import { useRoomTypes } from '../use-room-types';
import { QuoteForm } from './quote-form';
import { QuoteHistory } from './quote-history';
import { SharePanel } from './share-panel';

export default function EnquiryPage() {
  const { id } = useParams<{ id: string }>();
  const { property } = useAuth();
  const propertyId = property?.id;
  const { roomTypes, error: roomTypesError } = useRoomTypes(propertyId);
  const [enquiry, setEnquiry] = useState<EnquiryDetail | null>(null);
  const [error, setError] = useState('');
  const [justSent, setJustSent] = useState<{ emailed: boolean; wantedEmail: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [losing, setLosing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    if (!propertyId) return;
    setError('');
    try {
      setEnquiry(await api.get<EnquiryDetail>(`/properties/${propertyId}/enquiries/${id}`));
    } catch (err) {
      setError(errorText(err, "This enquiry didn't load."));
    }
  }, [propertyId, id]);

  useEffect(() => { void load(); }, [load]);

  const act = async (path: 'lost' | 'reopen', body: object) => {
    if (!propertyId) return;
    setBusy(true);
    setActionError('');
    try {
      await api.post(`/properties/${propertyId}/enquiries/${id}/${path}`, body);
      setLosing(false);
      setReason('');
      setJustSent(null);
      await load();
    } catch (err) {
      setActionError(errorText(err, 'That change was not saved.'));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="mx-auto max-w-3xl"><BackLink /><ErrorState message={error} onRetry={load} /></div>;
  if (!enquiry) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const canQuote = enquiry.status === 'new' || enquiry.status === 'quoted';
  const canLose = canQuote;
  const nights = enquiry.checkIn && enquiry.checkOut ? nightsBetween(enquiry.checkIn, enquiry.checkOut) : null;
  const booking = enquiry.booking;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackLink />
      <PageHeader
        title={enquiry.guestName}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Status value={enquiry.status} />
            {enquiry.followUpDue && <Status value="follow_up" label="Follow up due" tone="attention" />}
            <span>Came via {channelLabel(enquiry.channel).toLowerCase()}, {formatDateTime(enquiry.createdAt)}</span>
          </span>
        }
        actions={
          <>
            <Button variant="secondary" icon={<Pencil size={16} aria-hidden />} onClick={() => setEditing(true)}>Edit</Button>
            {canLose && <Button variant="secondary" onClick={() => setLosing(true)}>Mark as lost</Button>}
            {enquiry.status === 'lost' && <Button loading={busy} onClick={() => act('reopen', {})}>Reopen</Button>}
          </>
        }
      />
      {actionError && !losing && <Notice tone="critical">{actionError}</Notice>}

      {enquiry.status === 'lost' && (
        <Notice tone="info">
          Marked as lost{enquiry.lostReason ? `: ${enquiry.lostReason}` : ' with no reason given'}. Reopen it to quote again.
        </Notice>
      )}

      {booking && (
        <Notice
          tone={booking.status === 'pending' ? 'attention' : 'positive'}
          action={<LinkButton size="sm" variant="secondary" href={`/dashboard/bookings?booking=${booking.id}`}>Open booking {booking.referenceNumber}</LinkButton>}
        >
          {booking.status === 'pending' ? (
            <>
              The guest accepted. Booking {booking.referenceNumber} is waiting for the deposit of <Money amount={booking.depositAmount} />.
              {booking.holdExpiresAt
                ? <> The room is held until {formatDateTime(booking.holdExpiresAt)}.</>
                : ' No hold timer applies.'}
            </>
          ) : (
            <>Booking {booking.referenceNumber} is {booking.status === 'confirmed' ? 'confirmed' : booking.status.replace(/_/g, ' ')}.</>
          )}
        </Notice>
      )}

      <Panel title="Enquiry">
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <Item label="Phone">{enquiry.phone ? <a className="inline-flex min-h-11 items-center gap-2 text-primary underline sm:min-h-0" href={`tel:${enquiry.phone}`}><Phone size={16} aria-hidden />{enquiry.phone}</a> : 'Not given'}</Item>
          <Item label="Email">{enquiry.email ? <a className="inline-flex min-h-11 items-center gap-2 break-all text-primary underline sm:min-h-0" href={`mailto:${enquiry.email}`}><Mail size={16} aria-hidden />{enquiry.email}</a> : 'Not given'}</Item>
          <Item label="Stay">
            {enquiry.checkIn && enquiry.checkOut
              ? `${formatDate(enquiry.checkIn)} to ${formatDate(enquiry.checkOut)}${nights ? `, ${nights} ${nights === 1 ? 'night' : 'nights'}` : ''}`
              : 'Dates not given'}
          </Item>
          <Item label="Guests">{enquiry.guestCount ?? 'Not given'}</Item>
          <Item label="Room type">{enquiry.roomType?.name ?? 'Not chosen yet'}</Item>
          <Item label="Follow up on">{enquiry.followUpOn ? formatDate(enquiry.followUpOn) : 'No date set'}</Item>
          {enquiry.message && <Item label="What they asked" wide><span className="whitespace-pre-wrap">{enquiry.message}</span></Item>}
        </dl>
      </Panel>

      <SharePanel enquiry={enquiry} justSent={justSent} />
      {canQuote && (
        <QuoteForm
          key={enquiry.status + enquiry.updatedAt}
          enquiry={enquiry}
          roomTypes={roomTypes}
          roomTypesError={roomTypesError}
          onSent={(detail, sent) => {
            setEnquiry(detail);
            setJustSent(sent);
          }}
        />
      )}
      {enquiry.status === 'accepted' && !booking && <Notice tone="info">The guest accepted a quote. Quotes can’t be changed now.</Notice>}

      <QuoteHistory quotes={enquiry.quotes} />

      <EnquiryFormDialog
        open={editing}
        enquiry={enquiry}
        onClose={() => setEditing(false)}
        roomTypes={roomTypes}
        roomTypesError={roomTypesError}
        onSaved={() => {
          setEditing(false);
          void load();
        }}
      />

      <Dialog
        open={losing}
        onClose={() => setLosing(false)}
        title={`Mark ${enquiry.guestName} as lost`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setLosing(false)}>Keep it open</Button>
            <Button variant="danger" loading={busy} onClick={() => act('lost', reason.trim() ? { reason: reason.trim() } : {})}>Mark as lost</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm">You can reopen the enquiry later if they get back in touch.</p>
          <Field label="Why was it lost?" optional>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="For example: booked elsewhere, too expensive" />
          </Field>
          {actionError && <Notice tone="critical">{actionError}</Notice>}
        </div>
      </Dialog>
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/dashboard/enquiries" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
      <ArrowLeft size={16} aria-hidden /> All enquiries
    </Link>
  );
}

function Item({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
