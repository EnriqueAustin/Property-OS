"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  DataList,
  Field,
  PageHeader,
  Panel,
  Select,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { errorText } from "../_catalog/use-load";

interface AuditEntry {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

interface AuditPage {
  data: AuditEntry[];
  meta?: { totalPages: number; total: number };
}

const ACTIONS: Record<string, string> = {
  "booking.create": "Booking made",
  create: "Booking made",
  "booking.update": "Booking changed",
  modify: "Booking changed",
  "booking.cancel": "Booking cancelled",
  cancel: "Booking cancelled",
  "booking.noshow": "Marked as no-show",
  "booking.room_moved": "Guest moved to another room",
  check_in: "Guest checked in",
  check_out: "Guest checked out",
  "booking.checkout": "Guest checked out",
  payment_completed: "Payment received",
  "payment.confirm_eft": "EFT payment confirmed",
  "payment.refund": "Refund made",
  price_override: "Price changed by hand",
  "folio.item_voided": "Charge voided",
  "folio.item_deleted": "Charge removed",
  "availability.block": "Dates blocked",
  "availability.maintenance": "Room put under maintenance",
  "guest.create": "Guest added",
  "guest.update": "Guest changed",
  "guest.id_number_revealed": "Guest ID number viewed",
  "room.update": "Room changed",
  "rate_period.create": "Rate period added",
  "property.update": "Property changed",
  "settings.update": "Settings changed",
  "channel.create": "Channel connected",
  "channel.sync": "Channel synced",
  data_export: "Data exported",
  "user.create": "Person added",
  login: "Signed in",
  "user.login": "Signed in",
};

const ENTITIES: Record<string, string> = {
  booking: "Booking",
  payment: "Payment",
  guest: "Guest",
  property: "Property",
  folio_item: "Charge",
  enquiry_quote: "Quote",
  user: "Person",
};

const FILTER_ACTIONS = [
  "booking.create",
  "booking.update",
  "booking.cancel",
  "check_in",
  "check_out",
  "payment_completed",
  "payment.confirm_eft",
  "payment.refund",
  "price_override",
  "guest.id_number_revealed",
  "settings.update",
  "data_export",
];

const actionText = (a: string) =>
  ACTIONS[a] ?? a.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());
const changed = (e: AuditEntry) => {
  const keys = Object.keys(e.new_values ?? {});
  return keys.length
    ? `Changed: ${keys
        .slice(0, 6)
        .map((k) => k.replace(/_/g, " "))
        .join(", ")}${keys.length > 6 ? ` and ${keys.length - 6} more` : ""}`
    : "";
};
const about = (e: AuditEntry) =>
  `${ENTITIES[e.entity_type] ?? e.entity_type.replace(/_/g, " ")}${e.entity_id ? ` ${e.entity_id.slice(0, 8)}` : ""}`;

export default function ActivityLogPage() {
  const { property } = useAuth();
  const propertyId = property?.id;
  const [entity, setEntity] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AuditPage | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!propertyId) return;
    const params = new URLSearchParams({ page: String(page), limit: "30" });
    if (entity) params.set("entityType", entity);
    if (action) params.set("action", action);
    try {
      const res = await api.get<AuditPage | AuditEntry[]>(
        `/properties/${propertyId}/audit-log?${params}`,
      );
      setResult(Array.isArray(res) ? { data: res } : res);
      setError("");
    } catch (err) {
      setError(errorText(err, "The activity log did not load."));
    }
  }, [propertyId, page, entity, action]);

  useEffect(() => {
    setResult(null);
    void load();
  }, [load]);

  const totalPages = result?.meta?.totalPages ?? 1;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Activity log"
        description="Who changed what, newest first. Entries cannot be edited or deleted."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-lg">
        <Field label="About">
          <Select
            value={entity}
            onChange={(e) => {
              setEntity(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Everything</option>
            {Object.entries(ENTITIES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What happened">
          <Select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Anything</option>
            {FILTER_ACTIONS.map((value) => (
              <option key={value} value={value}>
                {actionText(value)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Panel flush>
        <DataList
          label="Activity log"
          rows={result?.data ?? null}
          error={error}
          onRetry={() => void load()}
          rowKey={(e) => e.id}
          columns={[
            {
              key: "when",
              header: "When",
              cell: (e) => formatDateTime(e.created_at),
            },
            {
              key: "what",
              header: "What happened",
              cell: (e) => actionText(e.action),
            },
            { key: "about", header: "About", cell: about },
            {
              key: "changed",
              header: "Details",
              cell: (e) => <span className="text-muted">{changed(e)}</span>,
              wideOnly: true,
            },
          ]}
          phone={(e) => ({
            title: actionText(e.action),
            aside: (
              <span className="text-sm text-muted">
                {formatDateTime(e.created_at)}
              </span>
            ),
            detail: [about(e), changed(e)].filter(Boolean).join(" · "),
          })}
          empty={{
            title: "Nothing recorded yet",
            body: "Bookings, payments, check-ins and settings changes are listed here as they happen.",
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
    </div>
  );
}
