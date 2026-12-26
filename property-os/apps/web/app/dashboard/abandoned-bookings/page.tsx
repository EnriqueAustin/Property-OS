"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  DataList,
  PageHeader,
  Panel,
  Status,
} from "../../components/ui";
import type { Tone } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatCurrency, formatDate, formatDateTime } from "../../lib/format";
import { plural } from "../_catalog/text";
import { errorText } from "../_catalog/use-load";

interface Stats {
  abandoned: { count: number; totalValue: number };
  emailSent: { count: number; totalValue: number };
  recovered: { count: number; totalValue: number };
  expired: { count: number; totalValue: number };
  recoveryRate: number;
}

interface Unfinished {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  check_in: string | null;
  check_out: string | null;
  step_reached: number;
  estimated_total: number | null;
  recovery_status: string;
  recovered_booking_ref: string | null;
  created_at: string;
}

const STEPS: Record<number, string> = {
  1: "Picked dates",
  2: "Picked a room",
  3: "Filled in their details",
  4: "Got as far as paying",
};

const STATE: Record<string, [string, Tone]> = {
  abandoned: ["Left", "attention"],
  email_sent: ["We emailed them", "info"],
  recovered: ["Came back and booked", "positive"],
  expired: ["Too late", "neutral"],
};

const FILTERS: [string, string][] = [
  ["", "All"],
  ["abandoned", "Left"],
  ["email_sent", "We emailed them"],
  ["recovered", "Came back"],
  ["expired", "Too late"],
];

const who = (b: Unfinished) =>
  b.first_name ? `${b.first_name} ${b.last_name ?? ""}`.trim() : b.email;
const stay = (b: Unfinished) =>
  b.check_in && b.check_out
    ? `${formatDate(b.check_in)} to ${formatDate(b.check_out)}`
    : b.check_in
      ? formatDate(b.check_in)
      : "No dates";
const state = (b: Unfinished) => {
  const [label, tone] = STATE[b.recovery_status] ?? [
    b.recovery_status,
    "neutral" as Tone,
  ];
  return <Status value={b.recovery_status} label={label} tone={tone} />;
};

export default function UnfinishedBookingsPage() {
  const { property } = useAuth();
  const propertyId = property?.id;
  const [filter, setFilter] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<Unfinished[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!propertyId) return;
    try {
      const [s, list] = await Promise.all([
        api.get<Stats>(`/properties/${propertyId}/abandoned-bookings/stats`),
        api.get<Unfinished[]>(
          `/properties/${propertyId}/abandoned-bookings${filter ? `?status=${filter}` : ""}`,
        ),
      ]);
      setStats(s);
      setRows(Array.isArray(list) ? list : []);
      setError("");
    } catch (err) {
      setError(errorText(err, "Unfinished bookings did not load."));
    }
  }, [propertyId, filter]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const open = stats?.abandoned.count ?? 0;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Unfinished bookings"
        description="Guests who started booking on your page but did not finish."
      />
      {stats && (
        <p className="mb-4 max-w-prose text-sm">
          All time: {plural(open, "guest")} left without booking, worth about{" "}
          {formatCurrency(stats.abandoned.totalValue)}.{" "}
          {stats.recovered.count > 0
            ? `${plural(stats.recovered.count, "guest")} came back after our reminder and booked (${formatCurrency(stats.recovered.totalValue)}).`
            : "None has come back after our reminder yet."}
        </p>
      )}
      <div role="group" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "primary" : "secondary"}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      <Panel flush>
        <DataList
          label="Unfinished bookings"
          rows={rows}
          error={error}
          onRetry={() => void load()}
          rowKey={(b) => b.id}
          columns={[
            {
              key: "who",
              header: "Guest",
              cell: (b) => (
                <span>
                  {who(b)}
                  <span className="block text-sm font-normal text-muted">
                    {b.email}
                  </span>
                </span>
              ),
            },
            { key: "stay", header: "Wanted to stay", cell: stay },
            {
              key: "step",
              header: "How far they got",
              cell: (b) => STEPS[b.step_reached] ?? "Started",
              wideOnly: true,
            },
            {
              key: "value",
              header: "Stay worth",
              align: "right",
              cell: (b) =>
                b.estimated_total
                  ? formatCurrency(Number(b.estimated_total))
                  : "–",
            },
            { key: "state", header: "Now", cell: state },
            {
              key: "when",
              header: "Left",
              cell: (b) => formatDateTime(b.created_at),
              wideOnly: true,
            },
          ]}
          phone={(b) => ({
            title: who(b),
            aside: state(b),
            detail: `${stay(b)} · ${STEPS[b.step_reached] ?? "Started"}${b.estimated_total ? ` · ${formatCurrency(Number(b.estimated_total))}` : ""}`,
          })}
          empty={{
            title: "Nobody left halfway",
            body: filter
              ? "Nothing matches this filter."
              : "When a guest starts booking and leaves, they are listed here so you can follow up.",
          }}
        />
      </Panel>
    </div>
  );
}
