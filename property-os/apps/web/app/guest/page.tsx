'use client';

import { Skeleton } from '../components/ui';
import { GuestShell } from '../components/guest/guest-shell';
import { BookingView } from './_parts/booking-view';
import { LookupForm } from './_parts/lookup-form';
import { usePortalSession } from './_parts/use-portal-session';

export default function GuestPortalPage() {
  const { token, booking, setBooking, checking, notice, reference, signOut } = usePortalSession();

  return (
    <GuestShell property={booking ? { name: booking.property.name, location: [booking.property.address, booking.property.city].filter(Boolean).join(', ') || null } : null} fallbackTitle="Your booking">
      {checking ? (
        <div className="space-y-3" role="status" aria-label="Opening your booking">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : booking && token ? (
        <BookingView booking={booking} token={token} onChange={setBooking} onSignOut={signOut} />
      ) : (
        <LookupForm initialReference={reference} notice={notice} />
      )}
    </GuestShell>
  );
}
