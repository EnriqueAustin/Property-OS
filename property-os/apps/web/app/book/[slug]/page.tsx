'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button, ErrorState, Panel, Skeleton } from '../../components/ui';
import { GuestShell } from '../../components/guest/guest-shell';
import { BookingHeld } from '../../components/guest/booking-held';
import { GuestApiError, errorMessage, guestRequest, saveGuestToken } from '../../components/guest/guest-api';
import { AskQuestion } from './ask-question';
import { DatesStep } from './dates-step';
import { DetailsStep } from './details-step';
import { ExtrasStep } from './extras-step';
import { RoomsStep } from './rooms-step';
import { ReviewStep } from './review-step';
import { StaySummary } from './stay-summary';
import { computeTotals, extraPrice, guestCount } from './pricing';
import type {
  Availability,
  AvailableRoom,
  BookingResult,
  Choice,
  Extra,
  GuestForm,
  IndividualRoom,
  Promo,
  PropertyInfo,
  RatePlan,
  Stay,
  Step,
} from './types';

const EMPTY_GUEST: GuestForm = { firstName: '', lastName: '', email: '', emailConfirm: '', phone: '', arrivalTime: '', idNumber: '', specialRequests: '' };
const EMPTY_PROMO: Promo = { code: '', discount: null, message: '', valid: null };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Reviews {
  averageRating: number;
  totalReviews: number;
}

export default function BookingPage() {
  const { slug } = useParams<{ slug: string }>();
  const [property, setProperty] = useState<PropertyInfo | null>(null);
  const [reviews, setReviews] = useState<Reviews | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<GuestApiError | null>(null);

  const [step, setStep] = useState<Step>('dates');
  const [stay, setStay] = useState<Stay>({ checkIn: '', checkOut: '', adults: 2, children: 0 });
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [ratePlans, setRatePlans] = useState<Record<string, RatePlan[]>>({});
  const [extras, setExtras] = useState<Extra[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [choice, setChoice] = useState<Choice | null>(null);
  const [guest, setGuest] = useState<GuestForm>(EMPTY_GUEST);
  const [pickedExtras, setPickedExtras] = useState<Set<string>>(new Set());
  const [promo, setPromo] = useState<Promo>(EMPTY_PROMO);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const attempt = useRef({ stay: '', id: '' });
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState<BookingResult | null>(null);
  const [asking, setAsking] = useState(false);

  const guests = guestCount(stay.adults, stay.children);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    Promise.all([
      guestRequest<PropertyInfo>(`/public/properties/${slug}`),
      guestRequest<Reviews>(`/public/properties/${slug}/reviews`).catch(() => null),
      guestRequest<Record<string, RatePlan[]>>(`/public/properties/${slug}/rate-plans`).catch(() => ({})),
      guestRequest<Extra[]>(`/public/properties/${slug}/packages?stage=booking`).catch(() => []),
    ])
      .then(([prop, rev, plans, packages]) => {
        setProperty(prop);
        if (rev && rev.totalReviews > 0) setReviews(rev);
        setRatePlans(plans);
        setExtras(Array.isArray(packages) ? packages.map((p) => ({ ...p, price: Number(p.price) })) : []);
      })
      .catch((err) => setLoadError(err instanceof GuestApiError ? err : new GuestApiError(errorMessage(err), 0)))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(load, [load]);

  const chosenExtras = useMemo(() => extras.filter((e) => pickedExtras.has(e.id)), [extras, pickedExtras]);
  const totals = useMemo(
    () => (choice && property && availability ? computeTotals({ choice, extras: chosenExtras, nights: availability.nights, guests, promo, property, levy: availability.levy }) : null),
    [choice, property, availability, chosenExtras, guests, promo],
  );
  const extraPrices = useMemo(
    () => Object.fromEntries(chosenExtras.map((e) => [e.id, extraPrice(e, availability?.nights ?? 0, guests)])),
    [chosenExtras, availability, guests],
  );

  // Lets the property follow up an unfinished booking once an email has been typed.
  const trackedEmail = guest.email.trim().toLowerCase();
  useEffect(() => {
    if (step === 'dates' || step === 'rooms' || step === 'done' || !choice || !availability || !EMAIL.test(trackedEmail)) return;
    const timer = setTimeout(() => {
      guestRequest('/public/bookings/track-progress', {
        method: 'POST',
        body: {
          propertySlug: slug,
          email: trackedEmail,
          firstName: guest.firstName.trim() || undefined,
          lastName: guest.lastName.trim() || undefined,
          checkIn: availability.checkIn,
          checkOut: availability.checkOut,
          roomTypeId: choice.room.roomTypeId,
          guestCount: guests,
          stepReached: 3,
          estimatedTotal: Math.round(choice.room.totalPrice * 100) / 100,
        },
      }).catch(() => undefined);
    }, 1500);
    return () => clearTimeout(timer);
  }, [step, trackedEmail, choice, availability, slug, guests, guest.firstName, guest.lastName]);

  const search = async () => {
    setSearching(true);
    setSearchError('');
    try {
      const query = new URLSearchParams({ checkIn: stay.checkIn, checkOut: stay.checkOut, guests: String(guests) });
      setAvailability(await guestRequest<Availability>(`/public/properties/${slug}/availability?${query}`));
      setStep('rooms');
    } catch (err) {
      setSearchError(errorMessage(err, 'We could not check availability. Please try again.'));
    }
    setSearching(false);
  };

  const choose = (room: AvailableRoom, individual: IndividualRoom | null, plan: RatePlan | null) => {
    setChoice({ room, individual, plan });
    setPickedExtras(new Set());
    setPromo(EMPTY_PROMO);
    setStep('details');
  };

  const goBackTo = (to: Step) => {
    setSubmitError('');
    setStep(to);
  };

  const afterDetails = () => setStep(extras.length > 0 ? 'extras' : 'review');

  const applyPromo = async () => {
    if (!promo.code.trim() || !totals || !availability) {
      setPromo({ ...promo, valid: false, message: 'Enter a promo code first.' });
      return;
    }
    try {
      const data = await guestRequest<{ valid: boolean; discountType?: string; discountValue?: number; reason?: string }>('/public/promo-codes/validate', {
        method: 'POST',
        body: {
          propertySlug: slug,
          code: promo.code.trim(),
          nights: availability.nights,
          totalAmount: totals.room + totals.planChange,
        },
      });
      const label = data.discountType === 'percentage' ? `${data.discountValue}%` : `R${data.discountValue}`;
      setPromo({
        ...promo,
        valid: data.valid,
        discount: data.valid ? { type: data.discountType ?? 'fixed', value: data.discountValue ?? 0 } : null,
        message: data.valid ? `${label} discount applied.` : data.reason || 'This code is not valid for your stay.',
      });
    } catch (err) {
      setPromo({ ...promo, valid: false, discount: null, message: errorMessage(err, 'We could not check this code.') });
    }
  };

  const submit = async () => {
    if (!choice || !availability || !property) return;
    setSubmitting(true);
    setSubmitError('');
    const stay = JSON.stringify([
      choice.individual?.id ?? choice.room.roomTypeId, choice.plan?.id, availability.checkIn, availability.checkOut, guest.email.trim().toLowerCase(),
    ]);
    if (attempt.current.stay !== stay) attempt.current = { stay, id: crypto.randomUUID() };
    try {
      const booking = await guestRequest<BookingResult>('/public/bookings', {
        method: 'POST',
        body: {
          propertySlug: slug,
          ...(choice.individual ? { roomId: choice.individual.id } : { roomTypeId: choice.room.roomTypeId }),
          checkIn: availability.checkIn,
          checkOut: availability.checkOut,
          guestCount: guests,
          guest: {
            firstName: guest.firstName.trim(),
            lastName: guest.lastName.trim(),
            email: guest.email.trim(),
            phone: guest.phone.trim(),
            idNumber: guest.idNumber.trim() || undefined,
          },
          specialRequests:
            [guest.specialRequests.trim(), guest.arrivalTime ? `Estimated arrival: ${guest.arrivalTime}` : ''].filter(Boolean).join('\n') || undefined,
          promoCode: promo.valid ? promo.code.trim() : undefined,
          ratePlanId: choice.plan?.id,
          packages: pickedExtras.size > 0 ? Array.from(pickedExtras).map((packageId) => ({ packageId, quantity: 1 })) : undefined,
          consent,
          requestId: attempt.current.id,
        },
      });
      if (booking.guestSession?.token) saveGuestToken(booking.guestSession.token);
      setResult(booking);
      setStep('done');
      window.scrollTo({ top: 0 });
    } catch (err) {
      // Without a clear refusal the booking may exist, so the next try must repeat the same request.
      const refused = err instanceof GuestApiError && err.status >= 400 && err.status < 500 && err.status !== 429;
      if (refused) attempt.current = { stay: '', id: '' };
      setSubmitError(errorMessage(err, 'We could not make this booking. Please try again.'));
    }
    setSubmitting(false);
  };

  if (loading) {
    return (
      <GuestShell fallbackTitle="Book your stay">
        <div className="space-y-3" role="status" aria-label="Loading">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </GuestShell>
    );
  }

  if (loadError || !property) {
    const missing = loadError?.status === 404;
    return (
      <GuestShell fallbackTitle="Book your stay">
        <Panel>
          <ErrorState
            title={missing ? 'We could not find this property' : "This page didn't load"}
            message={missing ? 'The link may be wrong, or the property is not taking online bookings right now.' : loadError?.message}
            onRetry={missing ? undefined : load}
          />
        </Panel>
      </GuestShell>
    );
  }

  const shellProperty = {
    name: property.name,
    location: property.location,
    coverImage: property.coverImage || property.photos[0] || null,
    rating: reviews ? { average: reviews.averageRating, count: reviews.totalReviews } : null,
  };

  const stepOrder: { id: Step; label: string }[] = [
    { id: 'dates', label: 'Dates and guests' },
    { id: 'rooms', label: 'Choose a room' },
    { id: 'details', label: 'Your details' },
    ...(extras.length > 0 ? [{ id: 'extras' as const, label: 'Extras' }] : []),
    { id: 'review', label: property.depositRequired ? 'Review and hold' : 'Review and book' },
  ];
  const stepIndex = stepOrder.findIndex((s) => s.id === step);

  const back: Partial<Record<Step, Step>> = { rooms: 'dates', details: 'rooms', extras: 'details', review: extras.length > 0 ? 'extras' : 'details' };
  const backTo = back[step];

  const ratesToChoose = choice && !choice.plan && (ratePlans[choice.room.roomTypeId] ?? []).length > 1 ? ratePlans[choice.room.roomTypeId]! : [];

  return (
    <GuestShell property={shellProperty}>
      <div className="space-y-4">
        {step === 'dates' && property.description && <p className="text-sm leading-relaxed text-muted">{property.description}</p>}

        {step !== 'done' && stepIndex >= 0 && (
          <nav aria-label="Booking steps">
            <p className="text-sm font-medium">
              Step {stepIndex + 1} of {stepOrder.length}: {stepOrder[stepIndex]!.label}
            </p>
            <ol className="mt-2 flex gap-1.5" aria-hidden>
              {stepOrder.map((s, i) => (
                <li key={s.id} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-primary' : 'bg-sunken'}`} />
              ))}
            </ol>
          </nav>
        )}

        {backTo && step !== 'done' && (
          <Button variant="quiet" size="sm" className="-ml-3" onClick={() => goBackTo(backTo)} icon={<ArrowLeft size={16} aria-hidden />}>
            Back
          </Button>
        )}

        {step === 'dates' && (
          <DatesStep property={property} stay={stay} onChange={setStay} onSearch={search} searching={searching} error={searchError} onAsk={() => setAsking(true)} />
        )}

        {step === 'rooms' && availability && (
          <RoomsStep
            property={property}
            availability={availability}
            ratePlans={ratePlans}
            stay={stay}
            onChoose={choose}
            onChangeStay={(next) => setStay({ ...stay, ...next })}
            onChangeDates={() => setStep('dates')}
            onAsk={() => setAsking(true)}
          />
        )}

        {(step === 'details' || step === 'extras' || step === 'review') && choice && availability && totals && (
          <StaySummary choice={choice} availability={availability} totals={totals} currency={property.currency} guests={guests} onChangeRoom={() => goBackTo('rooms')} />
        )}

        {step === 'details' && choice && (
          <DetailsStep
            form={guest}
            onChange={setGuest}
            ratesToChoose={ratesToChoose}
            chosenPlan={choice.plan}
            onChoosePlan={(plan) => setChoice({ ...choice, plan })}
            onContinue={afterDetails}
            continueLabel={extras.length > 0 ? 'Continue to extras' : 'Continue to review'}
          />
        )}

        {step === 'extras' && availability && (
          <ExtrasStep
            extras={extras}
            selected={pickedExtras}
            onToggle={(id) =>
              setPickedExtras((prev) => {
                const next = new Set(prev);
                if (!next.delete(id)) next.add(id);
                return next;
              })
            }
            nights={availability.nights}
            guests={guests}
            currency={property.currency}
            onContinue={() => setStep('review')}
          />
        )}

        {step === 'review' && choice && availability && totals && (
          <ReviewStep
            property={property}
            choice={choice}
            availability={availability}
            extras={chosenExtras}
            extraPrices={extraPrices}
            totals={totals}
            promo={promo}
            onPromoChange={(code) => setPromo({ code: code.toUpperCase(), discount: null, message: '', valid: null })}
            onApplyPromo={applyPromo}
            consent={consent}
            onConsent={setConsent}
            submitting={submitting}
            error={submitError}
            onSubmit={submit}
          />
        )}

        {step === 'done' && result && choice && availability && (
          <BookingHeld
            propertyName={property.name}
            location={property.location}
            reference={result.reference_number}
            status={result.status}
            holdExpiresAt={result.holdExpiresAt}
            depositAmount={Number(result.depositAmount) || 0}
            total={Number(result.grandTotal ?? result.total_price)}
            currency={property.currency}
            checkIn={availability.checkIn}
            checkOut={availability.checkOut}
            nights={availability.nights}
            roomName={choice.individual ? `${choice.individual.name}, ${choice.room.roomTypeName}` : choice.room.roomTypeName}
            planName={choice.plan?.name}
            guestName={`${guest.firstName.trim()} ${guest.lastName.trim()}`}
            email={guest.email.trim()}
            includedLevy={result.tourismLevyIncluded ? Number(result.tourismLevy) : 0}
            token={result.guestSession?.token ?? null}
            bookingId={result.id}
          />
        )}

      </div>

      <AskQuestion open={asking} onClose={() => setAsking(false)} slug={slug} propertyName={property.name} stay={stay} />
    </GuestShell>
  );
}
