'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState, Panel, Skeleton } from '../../components/ui';
import { GuestShell } from '../../components/guest/guest-shell';
import { BookingHeld } from '../../components/guest/booking-held';
import { GuestApiError, errorMessage, guestRequest, saveGuestToken } from '../../components/guest/guest-api';
import { AcceptForm, type AcceptDetails } from './accept-form';
import { Offer } from './offer';
import { QuoteAccepted, QuoteUnavailable } from './quote-states';
import type { AcceptResult, PublicQuote } from './types';

export default function QuotePage() {
  const { token } = useParams<{ token: string }>();
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<GuestApiError | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState('');
  const [stateNotice, setStateNotice] = useState('');
  const [accepted, setAccepted] = useState<{ result: AcceptResult; email: string; name: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    guestRequest<PublicQuote>(`/public/quotes/${encodeURIComponent(token)}`)
      .then(setQuote)
      .catch((err) => setLoadError(err instanceof GuestApiError ? err : new GuestApiError(errorMessage(err), 0)))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(load, [load]);

  const accept = async (details: AcceptDetails) => {
    setAccepting(true);
    setAcceptError('');
    try {
      const result = await guestRequest<AcceptResult>(`/public/quotes/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body: {
          firstName: details.firstName,
          lastName: details.lastName,
          email: details.email,
          phone: details.phone || undefined,
          specialRequests: details.specialRequests.trim() || undefined,
          acceptTerms: true,
        },
      });
      if (result.guestSession?.token) saveGuestToken(result.guestSession.token);
      setAccepted({ result, email: details.email, name: `${details.firstName} ${details.lastName}` });
      window.scrollTo({ top: 0 });
    } catch (err) {
      const status = err instanceof GuestApiError ? err.status : 0;
      if (status === 409 || status === 410) {
        setStateNotice(errorMessage(err));
        load();
      } else {
        setAcceptError(errorMessage(err));
      }
    }
    setAccepting(false);
  };

  if (loading && !quote) {
    return (
      <GuestShell fallbackTitle="Your quote">
        <div className="space-y-3" role="status" aria-label="Loading">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      </GuestShell>
    );
  }

  if (loadError || !quote) {
    const missing = loadError?.status === 404;
    return (
      <GuestShell fallbackTitle="Your quote">
        <Panel>
          <ErrorState
            title={missing ? 'We could not find this quote' : "This quote didn't load"}
            message={missing ? 'The link may be incomplete or wrong. Open it again from the message you were sent, or ask the property to send it again.' : loadError?.message}
            onRetry={missing ? undefined : load}
          />
        </Panel>
      </GuestShell>
    );
  }

  const property = { name: quote.property.name, location: quote.property.location, coverImage: quote.property.coverImageUrl || quote.room.photos[0] || null };
  const canAccept = quote.state === 'open' && quote.available;

  return (
    <GuestShell property={property}>
      {accepted ? (
        <BookingHeld
          propertyName={quote.property.name}
          location={quote.property.location}
          reference={accepted.result.referenceNumber}
          status={accepted.result.status}
          holdExpiresAt={accepted.result.holdExpiresAt}
          depositAmount={accepted.result.depositAmount}
          total={accepted.result.total}
          currency={accepted.result.currency}
          checkIn={accepted.result.checkIn}
          checkOut={accepted.result.checkOut}
          nights={quote.nights}
          roomName={quote.room.name}
          guestName={accepted.name}
          email={accepted.email}
          token={accepted.result.guestSession?.token ?? null}
          accessLinkEmailed={accepted.result.accessLinkEmailed}
          bookingId={accepted.result.guestSession?.bookingId ?? accepted.result.referenceNumber}
        />
      ) : (
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold">Your quote</h2>
            <p className="mt-1 text-sm text-muted">From {quote.property.name}. Nothing is booked until you accept it.</p>
          </div>
          {quote.state === 'accepted' ? (
            <QuoteAccepted quote={quote} />
          ) : (
            <>
              {!canAccept && <QuoteUnavailable quote={quote} notice={stateNotice} />}
              <Offer quote={quote} />
              {canAccept && <AcceptForm quote={quote} submitting={accepting} error={acceptError} onAccept={accept} />}
            </>
          )}
        </div>
      )}
    </GuestShell>
  );
}
