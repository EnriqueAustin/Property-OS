"use client";

import { Field, Input, Select, Textarea } from "../../components/ui";
import { api } from "../../lib/api";
import { CheckRow } from "../_catalog/check-row";
import { SectionPanel, useSection } from "./section";

export interface PropertyRecord {
  name?: string;
  description?: string;
  email?: string | null;
  phone?: string | null;
  vat_number?: string | null;
  check_in_time?: string;
  check_out_time?: string;
  min_stay_nights?: number;
  deposit_required?: boolean;
  deposit_percentage?: number | string;
  booking_mode?: string;
  cancellation_policy?: string;
  google_analytics_id?: string;
  wifi_name?: string;
  wifi_password?: string;
  house_rules?: string;
  local_tips?: string;
  emergency_contact?: string;
  photos?: string[];
}

interface SectionProps {
  propertyId: string;
  canEdit: boolean;
}

export function PropertyDetailsSection({
  propertyId,
  canEdit,
  record,
}: SectionProps & { record: PropertyRecord }) {
  const section = useSection(
    {
      name: record.name ?? "",
      description: record.description ?? "",
      email: record.email ?? "",
      phone: record.phone ?? "",
      vatNumber: record.vat_number ?? "",
      checkIn: record.check_in_time ?? "14:00",
      checkOut: record.check_out_time ?? "10:00",
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}`, {
        name: v.name.trim(),
        description: v.description,
        email: v.email.trim() || null,
        phone: v.phone.trim() || null,
        vat_number: v.vatNumber.replace(/\s/g, "") || null,
        check_in_time: v.checkIn || undefined,
        check_out_time: v.checkOut || undefined,
      });
    },
  );
  const v = section.value;
  const vatNumber = v.vatNumber.replace(/\s/g, "");
  const vatBad = !!vatNumber && !/^4\d{9}$/.test(vatNumber);
  return (
    <SectionPanel
      id="property"
      title="Property"
      description="Your name and contact details appear on quotes, invoices and your booking page."
      state={section}
      canEdit={canEdit}
      invalid={!v.name.trim() || vatBad}
    >
      <Field
        label="Property name"
        error={v.name.trim() ? undefined : "Add the name guests know you by."}
      >
        <Input
          value={v.name}
          onChange={(e) => section.set({ name: e.target.value })}
        />
      </Field>
      <Field
        label="Description"
        hint="Two or three sentences. Shown on your booking page."
      >
        <Textarea
          value={v.description}
          onChange={(e) => section.set({ description: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Email" optional>
          <Input
            type="email"
            value={v.email}
            onChange={(e) => section.set({ email: e.target.value })}
          />
        </Field>
        <Field label="Phone" optional>
          <Input
            type="tel"
            value={v.phone}
            onChange={(e) => section.set({ phone: e.target.value })}
          />
        </Field>
        <Field label="Check-in from">
          <Input
            type="time"
            value={v.checkIn}
            onChange={(e) => section.set({ checkIn: e.target.value })}
          />
        </Field>
        <Field label="Check-out by">
          <Input
            type="time"
            value={v.checkOut}
            onChange={(e) => section.set({ checkOut: e.target.value })}
          />
        </Field>
      </div>
      <Field
        label="VAT number"
        optional
        hint="Only if you are registered for VAT. Your prices then include 15% VAT, and new invoices show it."
        error={
          vatBad ? "A VAT number has 10 digits and starts with 4." : undefined
        }
      >
        <Input
          inputMode="numeric"
          value={v.vatNumber}
          onChange={(e) => section.set({ vatNumber: e.target.value })}
          className="sm:max-w-60"
        />
      </Field>
    </SectionPanel>
  );
}

export function GuestInfoSection({
  propertyId,
  canEdit,
  record,
  directions,
}: SectionProps & { record: PropertyRecord; directions: string }) {
  const section = useSection(
    {
      wifiName: record.wifi_name ?? "",
      wifiPassword: record.wifi_password ?? "",
      houseRules: record.house_rules ?? "",
      localTips: record.local_tips ?? "",
      emergencyContact: record.emergency_contact ?? "",
      directions,
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}`, {
        wifi_name: v.wifiName,
        wifi_password: v.wifiPassword,
        house_rules: v.houseRules,
        local_tips: v.localTips,
        emergency_contact: v.emergencyContact,
      });
      // Pre-arrival messages read wifi and directions from the notification settings.
      await api.patch(`/properties/${propertyId}/settings/notifications`, {
        wifi_name: v.wifiName,
        wifi_password: v.wifiPassword,
        directions: v.directions,
      });
    },
  );
  const v = section.value;
  return (
    <SectionPanel
      id="guest-information"
      title="Guest information"
      description="Guests see this in their pre-arrival message and on the guestbook page you share by QR code."
      state={section}
      canEdit={canEdit}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Wi-Fi name" optional>
          <Input
            value={v.wifiName}
            onChange={(e) => section.set({ wifiName: e.target.value })}
          />
        </Field>
        <Field label="Wi-Fi password" optional>
          <Input
            value={v.wifiPassword}
            onChange={(e) => section.set({ wifiPassword: e.target.value })}
            autoComplete="off"
          />
        </Field>
      </div>
      <Field
        label="Directions"
        optional
        hint="How to find you, where to park, gate or intercom details."
      >
        <Textarea
          value={v.directions}
          onChange={(e) => section.set({ directions: e.target.value })}
        />
      </Field>
      <Field label="House rules" optional>
        <Textarea
          value={v.houseRules}
          onChange={(e) => section.set({ houseRules: e.target.value })}
          placeholder="Quiet after 22:00, no smoking indoors"
        />
      </Field>
      <Field label="Local tips" optional>
        <Textarea
          value={v.localTips}
          onChange={(e) => section.set({ localTips: e.target.value })}
          placeholder="Restaurants, shops, things to do"
        />
      </Field>
      <Field label="Emergency contact" optional>
        <Input
          value={v.emergencyContact}
          onChange={(e) => section.set({ emergencyContact: e.target.value })}
          placeholder="Name and number"
        />
      </Field>
    </SectionPanel>
  );
}

export function BookingRulesSection({
  propertyId,
  canEdit,
  record,
}: SectionProps & { record: PropertyRecord }) {
  const section = useSection(
    {
      minStay: String(record.min_stay_nights || 1),
      bookingMode: record.booking_mode || "hotel",
      depositRequired: !!record.deposit_required,
      depositPercentage: String(Number(record.deposit_percentage) || 0),
      cancellationPolicy: record.cancellation_policy ?? "",
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}`, {
        min_stay_nights: Math.max(1, Math.round(Number(v.minStay) || 1)),
        booking_mode: v.bookingMode,
        deposit_required: v.depositRequired,
        deposit_percentage: v.depositRequired
          ? Number(v.depositPercentage) || 0
          : 0,
        cancellation_policy: v.cancellationPolicy,
      });
    },
  );
  const v = section.value;
  const percent = Number(v.depositPercentage);
  const percentBad = v.depositRequired && !(percent >= 1 && percent <= 100);
  return (
    <SectionPanel
      id="booking-rules"
      title="Booking rules"
      description="What guests have to agree to when they book."
      state={section}
      canEdit={canEdit}
      invalid={percentBad || !(Number(v.minStay) >= 1)}
    >
      <Field
        label="How guests choose a room"
        hint={
          v.bookingMode === "hotel"
            ? "Guests pick a room type and you assign the room."
            : "Guests see each room with its photos and pick the exact one."
        }
      >
        <Select
          value={v.bookingMode}
          onChange={(e) => section.set({ bookingMode: e.target.value })}
        >
          <option value="hotel">By room type</option>
          <option value="guesthouse">By individual room</option>
        </Select>
      </Field>
      <Field
        label="Shortest stay (nights)"
        error={Number(v.minStay) >= 1 ? undefined : "Enter 1 or more."}
      >
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          value={v.minStay}
          onChange={(e) => section.set({ minStay: e.target.value })}
          className="sm:max-w-40"
        />
      </Field>
      <CheckRow
        label="Ask for a deposit"
        hint="Guests pay this share of the stay to hold the booking."
        checked={v.depositRequired}
        onChange={(e) => section.set({ depositRequired: e.target.checked })}
      />
      {v.depositRequired && (
        <Field
          label="Deposit (% of the stay)"
          error={percentBad ? "Enter a percentage from 1 to 100." : undefined}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={v.depositPercentage}
            onChange={(e) => section.set({ depositPercentage: e.target.value })}
            className="sm:max-w-40"
          />
        </Field>
      )}
      <Field
        label="Cancellation policy"
        optional
        hint="Shown to guests before they book and on their confirmation."
      >
        <Textarea
          value={v.cancellationPolicy}
          onChange={(e) => section.set({ cancellationPolicy: e.target.value })}
        />
      </Field>
    </SectionPanel>
  );
}
