'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Money, Notice, Panel, Select, Skeleton, Textarea } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth-context';
import { errorText } from '../types';
import type { EnquiryDetail, QuotePreview, RoomTypeRef } from '../types';

interface Props {
  enquiry: EnquiryDetail;
  roomTypes: RoomTypeRef[] | null;
  roomTypesError?: string;
  onSent: (detail: EnquiryDetail, sent: { emailed: boolean; wantedEmail: boolean }) => void;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function QuoteForm({ enquiry, roomTypes, roomTypesError, onSent }: Props) {
  const { property, can } = useAuth();
  const canPrice = can('payments:manage');
  const [roomTypeId, setRoomTypeId] = useState(enquiry.roomType?.id ?? '');
  const [checkIn, setCheckIn] = useState(enquiry.checkIn ?? '');
  const [checkOut, setCheckOut] = useState(enquiry.checkOut ?? '');
  const [guestCount, setGuestCount] = useState(String(enquiry.guestCount ?? 2));
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [checking, setChecking] = useState(false);
  const [total, setTotal] = useState('');
  const [deposit, setDeposit] = useState('');
  const depositEdited = useRef(false);
  const [note, setNote] = useState('');
  const [validForDays, setValidForDays] = useState('3');
  const [sendEmail, setSendEmail] = useState(!!enquiry.email);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const guests = Number(guestCount);
  const ready = !!roomTypeId && !!checkIn && !!checkOut && checkOut > checkIn && Number.isInteger(guests) && guests >= 1;

  useEffect(() => {
    setPreview(null);
    setPreviewError('');
    if (!property || !ready) return;
    let live = true;
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.post<QuotePreview>(`/properties/${property.id}/enquiries/quote-preview`, {
          roomTypeId, checkIn, checkOut, guestCount: guests,
        });
        if (!live) return;
        setPreview(res);
        setTotal(String(res.suggestedTotal));
        setDeposit(String(res.depositAmount));
        depositEdited.current = false;
      } catch (err) {
        if (live) setPreviewError(errorText(err, "The price didn't load."));
      } finally {
        if (live) setChecking(false);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [property, ready, roomTypeId, checkIn, checkOut, guests]);

  const changeTotal = (value: string) => {
    setTotal(value);
    const n = Number(value);
    if (preview && !depositEdited.current && preview.suggestedTotal > 0 && Number.isFinite(n)) {
      setDeposit(String(round((preview.depositAmount / preview.suggestedTotal) * n)));
    }
  };

  const totalNum = Number(total);
  const depositNum = Number(deposit);
  const blocked = !preview || !preview.available || preview.restrictions.length > 0;
  const days = Number(validForDays);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property || !preview) return;
    if (!Number.isFinite(totalNum) || totalNum < 0) return setError('Enter the total in rand.');
    if (!Number.isFinite(depositNum) || depositNum < 0) return setError('Enter the deposit in rand.');
    if (depositNum > totalNum) return setError('The deposit can’t be more than the total.');
    if (!Number.isInteger(days) || days < 1 || days > 60) return setError('The quote can be valid for 1 to 60 days.');
    setBusy(true);
    setError('');
    const wantedEmail = sendEmail && !!enquiry.email;
    try {
      const detail = await api.post<EnquiryDetail>(`/properties/${property.id}/enquiries/${enquiry.id}/quotes`, {
        roomTypeId, checkIn, checkOut, guestCount: guests,
        ...(totalNum !== preview.suggestedTotal ? { total: totalNum } : {}),
        ...(depositNum !== preview.depositAmount ? { depositAmount: depositNum } : {}),
        note: note.trim() || undefined,
        validForDays: days,
        sendEmail: wantedEmail,
      });
      onSent(detail, { emailed: !!detail.emailed, wantedEmail });
    } catch (err) {
      setError(errorText(err, "The quote wasn't sent."));
    } finally {
      setBusy(false);
    }
  };

  const replacing = enquiry.status === 'quoted';

  return (
    <Panel
      title={replacing ? 'Send a new quote' : 'Quote'}
      description={replacing ? 'This replaces the quote the guest has now.' : 'Check the price, then send it. Sending does not hold the room: it is held only once the guest accepts.'}
    >
      <form onSubmit={send} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Room type" error={roomTypesError} className="sm:col-span-2">
            <Select value={roomTypeId} onChange={(e) => setRoomTypeId(e.target.value)} disabled={!roomTypes}>
              <option value="">Choose a room type</option>
              {roomTypes?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field label="Check-in">
            <Input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
          </Field>
          <Field label="Check-out" error={checkIn && checkOut && checkOut <= checkIn ? 'Check-out must be after check-in.' : undefined}>
            <Input type="date" value={checkOut} min={checkIn || undefined} onChange={(e) => setCheckOut(e.target.value)} />
          </Field>
          <Field label="Guests">
            <Input type="number" inputMode="numeric" min={1} max={100} value={guestCount} onChange={(e) => setGuestCount(e.target.value)} />
          </Field>
        </div>

        <div aria-live="polite" className="space-y-3">
          {!ready && <p className="text-sm text-muted">Choose a room type, dates and number of guests to see the price.</p>}
          {checking && <Skeleton className="h-16 w-full" />}
          {previewError && <Notice tone="critical">{previewError}</Notice>}
          {preview && !checking && !preview.available && (
            <Notice tone="critical">
              No {preview.roomType.name} room is free for these dates. Change the dates or the room type before you quote.
            </Notice>
          )}
          {preview && !checking && preview.available && preview.restrictions.length > 0 && (
            <Notice tone="attention">
              <p className="font-medium">This stay can’t be quoted as it stands.</p>
              <ul className="mt-1 list-disc pl-5">
                {preview.restrictions.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </Notice>
          )}
          {preview && !checking && preview.available && preview.restrictions.length === 0 && (
            <p className="text-sm text-muted">
              {preview.nights} {preview.nights === 1 ? 'night' : 'nights'}, {preview.freeRooms} {preview.freeRooms === 1 ? 'room' : 'rooms'} free. Suggested price{' '}
              <Money amount={preview.suggestedTotal} currency={preview.currency} />, deposit <Money amount={preview.depositAmount} currency={preview.currency} />.
              {preview.tourismLevy > 0 && <> A tourism levy of <Money amount={preview.tourismLevy} currency={preview.currency} /> is added on top.</>}
            </p>
          )}
        </div>

        {preview && !checking && !blocked && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Total (rand)"
                hint={canPrice ? 'You can change the price for this guest.' : 'Only someone who manages payments can change the price.'}
              >
                <Input type="number" inputMode="decimal" step="0.01" min={0} value={total} readOnly={!canPrice} onChange={(e) => changeTotal(e.target.value)} />
              </Field>
              <Field label="Deposit (rand)" hint="Due when the guest accepts.">
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  value={deposit}
                  onChange={(e) => {
                    depositEdited.current = true;
                    setDeposit(e.target.value);
                  }}
                />
              </Field>
              <Field label="Note to the guest" optional className="sm:col-span-2">
                <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Field label="Valid for (days)" hint="How long the guest has to accept.">
                <Input type="number" inputMode="numeric" min={1} max={60} value={validForDays} onChange={(e) => setValidForDays(e.target.value)} />
              </Field>
            </div>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={sendEmail && !!enquiry.email}
                disabled={!enquiry.email}
                onChange={(e) => setSendEmail(e.target.checked)}
              />
              <span>{enquiry.email ? `Also email the quote to ${enquiry.email}` : 'No email address saved, so the quote can’t be emailed'}</span>
            </label>
          </>
        )}

        {error && <Notice tone="critical">{error}</Notice>}
        <Button type="submit" loading={busy} disabled={blocked || checking} className="w-full sm:w-auto">
          {replacing ? 'Send new quote' : 'Send quote'}
        </Button>
      </form>
    </Panel>
  );
}
