"use client";

import Link from "next/link";
import { PageHeader, ErrorState, Skeleton, Panel } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { useLoad } from "../_catalog/use-load";
import { BookingPageSection, PhotosSection } from "./booking-page-section";
import {
  MessagesSection,
  type NotificationSettingsRecord,
} from "./messages-section";
import {
  PaymentsSection,
  type PaymentSettingsRecord,
} from "./payments-section";
import {
  BookingRulesSection,
  GuestInfoSection,
  PropertyDetailsSection,
  type PropertyRecord,
} from "./property-sections";

const JUMPS = [
  ["property", "Property"],
  ["photos", "Photos"],
  ["booking-page", "Booking page"],
  ["booking-rules", "Booking rules"],
  ["payments", "Payments"],
  ["guest-information", "Guest information"],
  ["messages", "Messages"],
] as const;

export default function SettingsPage() {
  const { property, can } = useAuth();
  const { data, error, loading, retry, propertyId } = useLoad(async (id) => {
    const [record, payments, notifications] = await Promise.all([
      api.get<PropertyRecord>(`/properties/${id}`),
      api.get<PaymentSettingsRecord>(`/properties/${id}/payment-settings`),
      api.get<NotificationSettingsRecord>(
        `/properties/${id}/settings/notifications`,
      ),
    ]);
    return { record, payments, notifications };
  });
  const canEdit = can("settings:manage");

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Property"
        description="Each section saves on its own. Changes you have not saved are marked."
      />
      {loading ? (
        <div className="space-y-4" role="status" aria-label="Loading">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : error || !data || !propertyId ? (
        <Panel>
          <ErrorState
            message={error || "Your settings could not be loaded."}
            onRetry={retry}
          />
        </Panel>
      ) : (
        <>
          <nav
            aria-label="Settings sections"
            className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
          >
            {JUMPS.map(([id, label]) => (
              <Link
                key={id}
                href={`#${id}`}
                className="flex min-h-11 shrink-0 items-center rounded-md border border-control bg-surface px-3 text-sm font-medium hover:bg-sunken"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="space-y-6">
            <PropertyDetailsSection
              propertyId={propertyId}
              canEdit={canEdit}
              record={data.record}
            />
            <PhotosSection
              propertyId={propertyId}
              canEdit={canEdit}
              initial={data.record.photos ?? []}
            />
            <BookingPageSection
              propertyId={propertyId}
              slug={property?.slug}
              canEdit={canEdit}
              analyticsId={data.record.google_analytics_id ?? ""}
            />
            <BookingRulesSection
              propertyId={propertyId}
              canEdit={canEdit}
              record={data.record}
            />
            <PaymentsSection
              propertyId={propertyId}
              canEdit={canEdit}
              record={data.payments}
            />
            <GuestInfoSection
              propertyId={propertyId}
              canEdit={canEdit}
              record={data.record}
              directions={data.notifications.directions ?? ""}
            />
            <MessagesSection
              propertyId={propertyId}
              canEdit={canEdit}
              record={data.notifications}
            />
          </div>
        </>
      )}
    </div>
  );
}
