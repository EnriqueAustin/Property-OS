"use client";

import Link from "next/link";
import { Field, Select, Notice } from "../../components/ui";
import { api } from "../../lib/api";
import { useFeatures } from "../../lib/features";
import { CheckRow } from "../_catalog/check-row";
import { SectionPanel, useSection } from "./section";

export interface NotificationSettingsRecord {
  email_booking_confirmation?: boolean;
  email_owner_new_booking?: boolean;
  email_cancellation?: boolean;
  email_payment_received?: boolean;
  whatsapp_booking_confirmation?: boolean;
  whatsapp_owner_new_booking?: boolean;
  email_pre_arrival?: boolean;
  pre_arrival_days_before?: number;
  email_post_stay_review?: boolean;
  post_stay_days_after?: number;
  whatsapp_check_in_info?: boolean;
  directions?: string;
  wifi_name?: string;
  wifi_password?: string;
}

const DAYS = [1, 2, 3, 5, 7];

function DaysSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (days: number) => void;
}) {
  return (
    <Field label={label} className="ml-8 max-w-48">
      <Select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {DAYS.map((d) => (
          <option key={d} value={d}>
            {d} {d === 1 ? "day" : "days"}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function MessagesSection({
  propertyId,
  canEdit,
  record,
}: {
  propertyId: string;
  canEdit: boolean;
  record: NotificationSettingsRecord;
}) {
  const section = useSection(
    {
      emailBookingConfirmation: record.email_booking_confirmation ?? true,
      emailOwnerNewBooking: record.email_owner_new_booking ?? true,
      emailCancellation: record.email_cancellation ?? true,
      emailPaymentReceived: record.email_payment_received ?? true,
      whatsappBookingConfirmation:
        record.whatsapp_booking_confirmation ?? false,
      whatsappOwnerNewBooking: record.whatsapp_owner_new_booking ?? false,
      whatsappCheckInInfo: record.whatsapp_check_in_info ?? false,
      emailPreArrival: record.email_pre_arrival ?? true,
      preArrivalDays: record.pre_arrival_days_before ?? 1,
      emailPostStayReview: record.email_post_stay_review ?? true,
      postStayDays: record.post_stay_days_after ?? 1,
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}/settings/notifications`, {
        email_booking_confirmation: v.emailBookingConfirmation,
        email_owner_new_booking: v.emailOwnerNewBooking,
        email_cancellation: v.emailCancellation,
        email_payment_received: v.emailPaymentReceived,
        whatsapp_booking_confirmation: v.whatsappBookingConfirmation,
        whatsapp_owner_new_booking: v.whatsappOwnerNewBooking,
        whatsapp_check_in_info: v.whatsappCheckInInfo,
        email_pre_arrival: v.emailPreArrival,
        pre_arrival_days_before: v.preArrivalDays,
        email_post_stay_review: v.emailPostStayReview,
        post_stay_days_after: v.postStayDays,
      });
    },
  );
  const v = section.value;
  const features = useFeatures();
  return (
    <SectionPanel
      id="messages"
      title="Messages"
      description={
        <>
          Which messages go out on their own. To see what was actually sent, and
          whether email and WhatsApp are connected, open{" "}
          <Link
            href="/dashboard/notifications"
            className="font-medium text-primary underline"
          >
            Messages
          </Link>
          .
        </>
      }
      state={section}
      canEdit={canEdit}
    >
      {features && !features.email && (
        <Notice tone="critical">Email is not connected yet, so none of these messages go out.</Notice>
      )}
      <div>
        <h3 className="text-base font-semibold">Email to guests</h3>
        <CheckRow
          label="Booking confirmation"
          hint="When a booking is confirmed."
          checked={v.emailBookingConfirmation}
          onChange={(e) =>
            section.set({ emailBookingConfirmation: e.target.checked })
          }
        />
        <CheckRow
          label="Payment received"
          hint="When a payment is recorded."
          checked={v.emailPaymentReceived}
          onChange={(e) =>
            section.set({ emailPaymentReceived: e.target.checked })
          }
        />
        <CheckRow
          label="Cancellation"
          hint="When a booking is cancelled. You get a copy."
          checked={v.emailCancellation}
          onChange={(e) => section.set({ emailCancellation: e.target.checked })}
        />
        <CheckRow
          label="Before arrival"
          hint="Directions, Wi-Fi and house information."
          checked={v.emailPreArrival}
          onChange={(e) => section.set({ emailPreArrival: e.target.checked })}
        />
        {v.emailPreArrival && (
          <DaysSelect
            label="Send before check-in"
            value={v.preArrivalDays}
            onChange={(d) => section.set({ preArrivalDays: d })}
          />
        )}
        <CheckRow
          label="After the stay"
          hint="Asks for a review."
          checked={v.emailPostStayReview}
          onChange={(e) =>
            section.set({ emailPostStayReview: e.target.checked })
          }
        />
        {v.emailPostStayReview && (
          <DaysSelect
            label="Send after check-out"
            value={v.postStayDays}
            onChange={(d) => section.set({ postStayDays: d })}
          />
        )}
      </div>
      <div className="border-t border-border pt-4">
        <h3 className="text-base font-semibold">Email to you</h3>
        <CheckRow
          label="New booking"
          hint="When a guest books."
          checked={v.emailOwnerNewBooking}
          onChange={(e) =>
            section.set({ emailOwnerNewBooking: e.target.checked })
          }
        />
      </div>
      {features?.whatsapp && <div className="border-t border-border pt-4">
        <h3 className="text-base font-semibold">WhatsApp</h3>
        <CheckRow
          label="Booking confirmation to guest"
          checked={v.whatsappBookingConfirmation}
          onChange={(e) =>
            section.set({ whatsappBookingConfirmation: e.target.checked })
          }
        />
        <CheckRow
          label="Check-in details to guest"
          hint="Directions and Wi-Fi."
          checked={v.whatsappCheckInInfo}
          onChange={(e) =>
            section.set({ whatsappCheckInInfo: e.target.checked })
          }
        />
        <CheckRow
          label="New booking to you"
          checked={v.whatsappOwnerNewBooking}
          onChange={(e) =>
            section.set({ whatsappOwnerNewBooking: e.target.checked })
          }
        />
      </div>}
    </SectionPanel>
  );
}
