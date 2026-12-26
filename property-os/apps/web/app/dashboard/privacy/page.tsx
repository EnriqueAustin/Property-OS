"use client";

import { useEffect, useState } from "react";
import {
  Button,
  DataList,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Panel,
  SkeletonRows,
  Status,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { CheckRow } from "../_catalog/check-row";
import { errorText, useLoad } from "../_catalog/use-load";
import { SectionPanel, useSection } from "../settings/section";

interface ConsentRecord {
  id: string;
  consent_type: string;
  status: string;
  granted_at: string;
  withdrawn_at: string | null;
  guest: { first_name: string; last_name: string; email: string } | null;
}

interface Retention {
  guest_data_retention_days: number;
  booking_data_retention_days: number;
  payment_data_retention_days: number;
  auto_anonymize_expired: boolean;
  privacy_policy_url: string | null;
  data_officer_email: string | null;
}

interface ConsentPage {
  data: ConsentRecord[];
  meta?: { totalPages: number; total: number };
}

const KIND: Record<string, string> = {
  data_processing: "Keeping their details for the booking",
  marketing_email: "Marketing email",
  marketing_whatsapp: "Marketing WhatsApp",
  third_party_sharing: "Sharing with other companies",
};

const guestName = (c: ConsentRecord) =>
  c.guest ? `${c.guest.first_name} ${c.guest.last_name}` : "Unknown guest";
const state = (c: ConsentRecord) => (
  <Status
    value={c.status}
    label={c.status === "granted" ? "Agreed" : "Withdrawn"}
    tone={c.status === "granted" ? "positive" : "neutral"}
  />
);

function Consents({ propertyId }: { propertyId: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ConsentPage | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setResult(null);
    api
      .get<ConsentPage | ConsentRecord[]>(
        `/properties/${propertyId}/consents?page=${page}&limit=20`,
      )
      .then((r) => {
        setResult(Array.isArray(r) ? { data: r } : r);
        setError("");
      })
      .catch((err) =>
        setError(errorText(err, "Consent records did not load.")),
      );
  }, [propertyId, page, attempt]);

  const totalPages = result?.meta?.totalPages ?? 1;
  return (
    <>
      <Panel flush>
        <DataList
          label="Guest consent"
          rows={result?.data ?? null}
          error={error}
          onRetry={() => setAttempt((n) => n + 1)}
          rowKey={(c) => c.id}
          columns={[
            {
              key: "guest",
              header: "Guest",
              cell: (c) => (
                <span>
                  {guestName(c)}
                  <span className="block text-sm font-normal text-muted">
                    {c.guest?.email}
                  </span>
                </span>
              ),
            },
            {
              key: "kind",
              header: "What they agreed to",
              cell: (c) =>
                KIND[c.consent_type] ?? c.consent_type.replace(/_/g, " "),
            },
            { key: "state", header: "Now", cell: state },
            {
              key: "when",
              header: "Agreed on",
              cell: (c) => formatDateTime(c.granted_at),
              wideOnly: true,
            },
            {
              key: "out",
              header: "Withdrawn on",
              cell: (c) =>
                c.withdrawn_at ? formatDateTime(c.withdrawn_at) : "–",
              wideOnly: true,
            },
          ]}
          phone={(c) => ({
            title: guestName(c),
            aside: state(c),
            detail: `${KIND[c.consent_type] ?? c.consent_type} · ${formatDateTime(c.granted_at)}`,
          })}
          empty={{
            title: "No consent records yet",
            body: "When a guest books, what they agree to is recorded here.",
          }}
        />
      </Panel>
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3 text-sm">
          <Button
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Newer
          </Button>
          <span className="text-muted">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            Older
          </Button>
        </div>
      )}
    </>
  );
}

const whole = (value: string, min: number) =>
  Number.isInteger(Number(value)) && Number(value) >= min;

function RetentionForm({
  propertyId,
  canEdit,
  record,
}: {
  propertyId: string;
  canEdit: boolean;
  record: Retention;
}) {
  const section = useSection(
    {
      guestDays: String(record.guest_data_retention_days),
      bookingDays: String(record.booking_data_retention_days),
      paymentDays: String(record.payment_data_retention_days),
      autoAnonymise: record.auto_anonymize_expired,
      policyUrl: record.privacy_policy_url ?? "",
      officerEmail: record.data_officer_email ?? "",
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}/data-retention`, {
        guestDataRetentionDays: Number(v.guestDays),
        bookingDataRetentionDays: Number(v.bookingDays),
        paymentDataRetentionDays: Number(v.paymentDays),
        autoAnonymizeExpired: v.autoAnonymise,
        privacyPolicyUrl: v.policyUrl.trim() || undefined,
        dataOfficerEmail: v.officerEmail.trim() || undefined,
      });
    },
  );
  const v = section.value;
  const days = (
    label: string,
    key: "guestDays" | "bookingDays" | "paymentDays",
    min: number,
    hint: string,
  ) => (
    <Field
      label={label}
      hint={hint}
      error={whole(v[key], min) ? undefined : `Enter ${min} days or more.`}
    >
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        value={v[key]}
        onChange={(e) => section.set({ [key]: e.target.value })}
      />
    </Field>
  );
  const invalid =
    !whole(v.guestDays, 30) ||
    !whole(v.bookingDays, 365) ||
    !whole(v.paymentDays, 365);
  return (
    <SectionPanel
      id="retention"
      title="How long we keep records"
      description="South African law (POPIA) says to keep personal details only as long as you need them."
      state={section}
      canEdit={canEdit}
      invalid={invalid}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {days(
          "Guest details (days)",
          "guestDays",
          30,
          "Names, contact details, ID numbers.",
        )}
        {days("Bookings (days)", "bookingDays", 365, "At least 365.")}
        {days(
          "Payments (days)",
          "paymentDays",
          365,
          "Tax records usually need 5 years or more.",
        )}
      </div>
      <CheckRow
        label="Anonymise guest details when the time is up"
        hint="Names and contact details are removed. Bookings and amounts stay so your reports still add up."
        checked={v.autoAnonymise}
        onChange={(e) => section.set({ autoAnonymise: e.target.checked })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your privacy policy link" optional>
          <Input
            type="url"
            value={v.policyUrl}
            onChange={(e) => section.set({ policyUrl: e.target.value })}
            placeholder="https://yourplace.co.za/privacy"
          />
        </Field>
        <Field
          label="Who guests contact about their data"
          optional
          hint="Your information officer's email."
        >
          <Input
            type="email"
            value={v.officerEmail}
            onChange={(e) => section.set({ officerEmail: e.target.value })}
          />
        </Field>
      </div>
    </SectionPanel>
  );
}

export default function PrivacyPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<"consent" | "retention">("consent");
  const { data, error, loading, retry, propertyId } = useLoad((id) =>
    api.get<Retention>(`/properties/${id}/data-retention`),
  );
  const canView = can("settings:view");

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Privacy"
        description="What guests have agreed to, and how long you keep their details."
      />
      <div role="group" aria-label="Privacy view" className="mb-4 flex gap-2">
        <Button
          variant={tab === "consent" ? "primary" : "secondary"}
          aria-pressed={tab === "consent"}
          onClick={() => setTab("consent")}
        >
          Guest consent
        </Button>
        {canView && (
          <Button
            variant={tab === "retention" ? "primary" : "secondary"}
            aria-pressed={tab === "retention"}
            onClick={() => setTab("retention")}
          >
            Keeping records
          </Button>
        )}
      </div>
      {!propertyId ? null : tab === "consent" ? (
        <Consents propertyId={propertyId} />
      ) : loading ? (
        <Panel flush>
          <SkeletonRows rows={4} />
        </Panel>
      ) : error || !data ? (
        <Panel>
          <ErrorState message={error} onRetry={retry} />
        </Panel>
      ) : (
        <RetentionForm
          propertyId={propertyId}
          canEdit={can("settings:manage")}
          record={data}
        />
      )}
    </div>
  );
}
