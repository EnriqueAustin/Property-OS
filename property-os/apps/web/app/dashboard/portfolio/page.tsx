"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, DataList, PageHeader, Panel } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatCurrency } from "../../lib/format";
import { plural } from "../_catalog/text";
import { useLoad } from "../_catalog/use-load";
import { RateRules } from "./rates";

interface PropertySummary {
  id: string;
  name: string;
  revenue_mtd: number;
  bookings_mtd: number;
  occupancy_rate: number;
  todays_checkins: number;
}

interface Portfolio {
  properties: PropertySummary[];
  totals: {
    revenue_mtd: number;
    total_bookings: number;
    avg_occupancy: number;
    todays_checkins: number;
  };
}

export default function PortfolioPage() {
  const { properties, selectProperty, can } = useAuth();
  const [tab, setTab] = useState<"overview" | "rates">("overview");
  const { data, error, loading, retry } = useLoad(() =>
    api.get<Portfolio>("/properties/portfolio/overview"),
  );
  const list = data?.properties ?? null;
  const totals = data?.totals;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="All properties"
        description="Every property you run, side by side. Money is what has been paid so far this month."
      />
      <div role="group" aria-label="Portfolio view" className="mb-4 flex gap-2">
        <Button
          variant={tab === "overview" ? "primary" : "secondary"}
          aria-pressed={tab === "overview"}
          onClick={() => setTab("overview")}
        >
          Compare
        </Button>
        <Button
          variant={tab === "rates" ? "primary" : "secondary"}
          aria-pressed={tab === "rates"}
          onClick={() => setTab("rates")}
        >
          Price rules
        </Button>
      </div>

      {tab === "rates" ? (
        <RateRules canManage={can("pricing:manage")} />
      ) : (
        <>
          <Panel flush>
            <DataList
              label="Properties"
              rows={list}
              loading={loading}
              error={error}
              onRetry={retry}
              rowKey={(p) => p.id}
              columns={[
                { key: "name", header: "Property", cell: (p) => p.name },
                {
                  key: "in",
                  header: "Arriving today",
                  align: "right",
                  cell: (p) => p.todays_checkins,
                },
                {
                  key: "occ",
                  header: "Occupancy this month",
                  align: "right",
                  cell: (p) => `${p.occupancy_rate}%`,
                },
                {
                  key: "book",
                  header: "Bookings this month",
                  align: "right",
                  cell: (p) => p.bookings_mtd,
                  wideOnly: true,
                },
                {
                  key: "rev",
                  header: "Paid this month",
                  align: "right",
                  cell: (p) => formatCurrency(p.revenue_mtd),
                },
                {
                  key: "open",
                  header: "",
                  align: "right",
                  cell: (p) => {
                    const match = properties.find((x) => x.id === p.id);
                    return match ? (
                      <Link
                        href="/dashboard"
                        onClick={() => selectProperty(match)}
                        className="font-medium text-primary hover:underline"
                        aria-label={`Switch to ${p.name}`}
                      >
                        Switch to
                      </Link>
                    ) : null;
                  },
                },
              ]}
              phone={(p) => ({
                title: p.name,
                aside: (
                  <span className="tabular font-medium">
                    {formatCurrency(p.revenue_mtd)}
                  </span>
                ),
                detail: `${plural(p.todays_checkins, "arrival")} today · ${p.occupancy_rate}% full this month · ${plural(p.bookings_mtd, "booking")}`,
              })}
              onOpen={(p) => {
                const match = properties.find((x) => x.id === p.id);
                if (match) {
                  selectProperty(match);
                  window.location.assign("/dashboard");
                }
              }}
              openLabel={(p) => `Switch to ${p.name}`}
              empty={{
                title: "Just one property",
                body: "Add more properties and they are compared here.",
              }}
            />
          </Panel>
          {totals && list && list.length > 1 && (
            <p className="mt-4 text-sm text-muted">
              Across all {list.length} properties this month:{" "}
              {formatCurrency(totals.revenue_mtd)} paid,{" "}
              {plural(totals.total_bookings, "booking")}, {totals.avg_occupancy}
              % average occupancy, {plural(totals.todays_checkins, "arrival")}{" "}
              today.
            </p>
          )}
        </>
      )}
    </div>
  );
}
