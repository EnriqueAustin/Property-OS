"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Panel,
  SkeletonRows,
  Status,
} from "../../components/ui";
import type { Tone } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { CheckRow } from "../_catalog/check-row";
import { useFlash } from "../_catalog/flash";
import { errorText, useLoad } from "../_catalog/use-load";
import { SectionPanel, useSection } from "../settings/section";

interface Alert {
  id: string;
  alert_type: string;
  severity: string;
  status: string;
  title: string;
  message: string;
  suggested_action: string | null;
  created_at: string;
}

type AlertStatus = "active" | "acknowledged" | "dismissed" | "resolved";
type Counts = Record<AlertStatus, number>;

interface AlertSettings {
  enabled: boolean;
  low_occupancy_threshold: number;
  low_occupancy_lookahead_days: number;
  no_bookings_days: number;
  high_cancellation_threshold: number;
  revenue_drop_threshold: number;
  email_alerts: boolean;
}

const SEVERITY: Record<string, [string, Tone]> = {
  critical: ["Urgent", "critical"],
  warning: ["Keep an eye on it", "attention"],
  info: ["For your information", "info"],
};

const KIND: Record<string, string> = {
  low_occupancy: "Quiet days ahead",
  pricing_suggestion: "Price suggestion",
  no_bookings: "No bookings",
  high_cancellation: "Many cancellations",
  revenue_drop: "Income down",
  invoice_failed: "Invoice not made",
  channel_conflict: "Booking clash",
  payment_problem: "Payment",
  email_failed: "Email not sent",
};

const FILTERS: [AlertStatus, string][] = [
  ["active", "Open"],
  ["acknowledged", "Seen"],
  ["resolved", "Resolved"],
  ["dismissed", "Dismissed"],
];

const unwrap = <T,>(res: T | { data: T }): T =>
  res && typeof res === "object" && "data" in res
    ? (res as { data: T }).data
    : (res as T);

function AlertList({
  propertyId,
  canManage,
}: {
  propertyId: string;
  canManage: boolean;
}) {
  const flash = useFlash();
  const [filter, setFilter] = useState<AlertStatus>("active");
  const [page, setPage] = useState(1);
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, count] = await Promise.all([
        api.get<{ data: Alert[]; meta?: { totalPages: number } }>(
          `/properties/${propertyId}/alerts?status=${filter}&page=${page}&limit=20`,
        ),
        api.get<Counts | { data: Counts }>(
          `/properties/${propertyId}/alerts/counts`,
        ),
      ]);
      setAlerts(Array.isArray(list) ? list : (list.data ?? []));
      setTotalPages(Array.isArray(list) ? 1 : (list.meta?.totalPages ?? 1));
      setCounts(unwrap(count));
      setError("");
    } catch (err) {
      setError(errorText(err, "Alerts did not load."));
    }
  }, [propertyId, filter, page]);

  useEffect(() => {
    setAlerts(null);
    void load();
  }, [load]);

  const update = async (a: Alert, status: AlertStatus) => {
    setBusy(a.id);
    try {
      await api.patch(`/properties/${propertyId}/alerts/${a.id}`, { status });
      await load();
    } catch (err) {
      flash.show(errorText(err, "That did not save. Try again."), "critical");
    } finally {
      setBusy(null);
    }
  };

  const scan = async () => {
    setScanning(true);
    try {
      await api.post(`/properties/${propertyId}/alerts/scan`);
      await load();
      flash.show("Checked your bookings. New alerts, if any, are listed.");
    } catch (err) {
      flash.show(
        errorText(err, "The check did not run. Try again."),
        "critical",
      );
    } finally {
      setScanning(false);
    }
  };

  return (
    <>
      {flash.notice}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Show alerts that are"
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map(([key, name]) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "primary" : "secondary"}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                setPage(1);
              }}
            >
              {name}
              {counts ? ` (${counts[key] ?? 0})` : ""}
            </Button>
          ))}
        </div>
        {canManage && (
          <Button
            variant="quiet"
            size="sm"
            className="sm:ml-auto"
            loading={scanning}
            icon={<RefreshCw size={16} aria-hidden />}
            onClick={scan}
          >
            Check now
          </Button>
        )}
      </div>
      <Panel flush>
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !alerts ? (
          <SkeletonRows rows={3} />
        ) : alerts.length === 0 ? (
          <EmptyState
            title={filter === "active" ? "Nothing needs you" : "Nothing here"}
          >
            {filter === "active"
              ? "We check your bookings every day and list anything unusual here."
              : "Alerts you have moved to this list show up here."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {alerts.map((a) => {
              const [sevLabel, tone] = SEVERITY[a.severity] ?? [
                a.severity,
                "neutral" as Tone,
              ];
              return (
                <li key={a.id} className="px-4 py-4 md:px-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Status value={a.severity} label={sevLabel} tone={tone} />
                    <span className="text-sm text-muted">
                      {KIND[a.alert_type] ?? a.alert_type.replace(/_/g, " ")} ·{" "}
                      {formatDateTime(a.created_at)}
                    </span>
                  </div>
                  <h3 className="mt-2 font-medium">{a.title}</h3>
                  <p className="mt-1 text-sm">{a.message}</p>
                  {a.suggested_action && (
                    <p className="mt-1 text-sm text-muted">
                      What you could do: {a.suggested_action}
                    </p>
                  )}
                  {canManage &&
                    (a.status === "active" || a.status === "acknowledged") && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {a.status === "active" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busy === a.id}
                            onClick={() => update(a, "acknowledged")}
                          >
                            Mark as seen
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy === a.id}
                          onClick={() => update(a, "resolved")}
                        >
                          Sorted
                        </Button>
                        <Button
                          size="sm"
                          variant="quiet"
                          loading={busy === a.id}
                          onClick={() => update(a, "dismissed")}
                        >
                          Ignore
                        </Button>
                      </div>
                    )}
                </li>
              );
            })}
          </ul>
        )}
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

const inRange = (value: string, min: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max;
};

function AlertSettingsForm({
  propertyId,
  canEdit,
  record,
}: {
  propertyId: string;
  canEdit: boolean;
  record: AlertSettings;
}) {
  const section = useSection(
    {
      enabled: record.enabled,
      emailAlerts: record.email_alerts,
      lowOccupancy: String(record.low_occupancy_threshold),
      lookahead: String(record.low_occupancy_lookahead_days),
      noBookings: String(record.no_bookings_days),
      cancellations: String(record.high_cancellation_threshold),
      revenueDrop: String(record.revenue_drop_threshold),
    },
    async (v) => {
      await api.patch(`/properties/${propertyId}/alerts/settings`, {
        enabled: v.enabled,
        emailAlerts: v.emailAlerts,
        lowOccupancyThreshold: Number(v.lowOccupancy),
        lowOccupancyLookaheadDays: Number(v.lookahead),
        noBookingsDays: Number(v.noBookings),
        highCancellationThreshold: Number(v.cancellations),
        revenueDropThreshold: Number(v.revenueDrop),
      });
    },
  );
  const v = section.value;
  const rule = (
    label: string,
    key: keyof typeof v,
    min: number,
    max: number,
    hint: string,
  ) => (
    <Field
      label={label}
      hint={hint}
      error={
        inRange(v[key] as string, min, max)
          ? undefined
          : `Enter a whole number from ${min} to ${max}.`
      }
    >
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={v[key] as string}
        onChange={(e) => section.set({ [key]: e.target.value })}
      />
    </Field>
  );
  const invalid = !(
    inRange(v.lowOccupancy, 5, 90) &&
    inRange(v.lookahead, 1, 30) &&
    inRange(v.noBookings, 1, 60) &&
    inRange(v.cancellations, 5, 80) &&
    inRange(v.revenueDrop, 5, 80)
  );
  return (
    <SectionPanel
      id="alert-settings"
      title="Alert rules"
      description="When we should warn you."
      state={section}
      canEdit={canEdit}
      invalid={invalid}
    >
      <CheckRow
        label="Watch my bookings and warn me"
        checked={v.enabled}
        onChange={(e) => section.set({ enabled: e.target.checked })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {rule(
          "Quiet days: below this occupancy (%)",
          "lowOccupancy",
          5,
          90,
          "Warn when upcoming days fill less than this.",
        )}
        {rule(
          "Quiet days: look ahead (days)",
          "lookahead",
          1,
          30,
          "How far ahead to look.",
        )}
        {rule(
          "No bookings for (days)",
          "noBookings",
          1,
          60,
          "Warn after this many days without a new booking.",
        )}
        {rule(
          "Cancellations above (%)",
          "cancellations",
          5,
          80,
          "Warn when more than this share of bookings cancel.",
        )}
        {rule(
          "Income down by (%)",
          "revenueDrop",
          5,
          80,
          "Warn when income falls by this much on the last period.",
        )}
      </div>
      <CheckRow
        label="Email me about urgent alerts"
        checked={v.emailAlerts}
        onChange={(e) => section.set({ emailAlerts: e.target.checked })}
      />
    </SectionPanel>
  );
}

export default function AlertsPage() {
  const { can } = useAuth();
  const { data, error, loading, retry, propertyId } = useLoad((id) =>
    api.get<AlertSettings | { data: AlertSettings }>(
      `/properties/${id}/alerts/settings`,
    ),
  );
  const [tab, setTab] = useState<"alerts" | "rules">("alerts");
  const canManage = can("notifications:manage");

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Alerts"
        description="Warnings and price ideas from your booking numbers."
      />
      <div role="group" aria-label="Alerts view" className="mb-4 flex gap-2">
        <Button
          variant={tab === "alerts" ? "primary" : "secondary"}
          aria-pressed={tab === "alerts"}
          onClick={() => setTab("alerts")}
        >
          Alerts
        </Button>
        {can("settings:view") && (<Button variant={tab === "rules" ? "primary" : "secondary"} aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>Alert rules</Button>)}
      </div>
      {!propertyId ? null : tab === "alerts" ? (
        <AlertList propertyId={propertyId} canManage={canManage} />
      ) : loading ? (
        <Panel flush>
          <SkeletonRows rows={4} />
        </Panel>
      ) : error || !data ? (
        <Panel>
          <ErrorState message={error} onRetry={retry} />
        </Panel>
      ) : (
        <AlertSettingsForm
          propertyId={propertyId}
          canEdit={can("settings:manage")}
          record={unwrap(data)}
        />
      )}
    </div>
  );
}
