"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button, Notice, PageHeader, Panel } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { errorText } from "../_catalog/use-load";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api";

interface ExportTarget {
  key: string;
  label: string;
  description: string;
  path: string;
  filename: string;
}

const TARGETS: ExportTarget[] = [
  {
    key: "bookings",
    label: "Bookings",
    description: "Every booking with dates, status and totals. Opens in Excel.",
    path: "export/bookings.csv",
    filename: "bookings.csv",
  },
  {
    key: "guests",
    label: "Guests",
    description: "Guest names and contact details. Opens in Excel.",
    path: "export/guests.csv",
    filename: "guests.csv",
  },
  {
    key: "invoices",
    label: "Invoices",
    description: "Invoices with VAT and totals. Opens in Excel.",
    path: "export/invoices.csv",
    filename: "invoices.csv",
  },
  {
    key: "payments",
    label: "Payments",
    description: "Every payment, whichever way it was made. Opens in Excel.",
    path: "export/payments.csv",
    filename: "payments.csv",
  },
  {
    key: "rooms",
    label: "Rooms",
    description: "Your rooms and how they are set up. Opens in Excel.",
    path: "export/rooms.csv",
    filename: "rooms.csv",
  },
  {
    key: "all",
    label: "Everything",
    description:
      "One file with all of the above, for a full backup or to move to another system.",
    path: "export/all.json",
    filename: "export.json",
  },
];

export default function DataExportPage() {
  const { property, can } = useAuth();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const allowed = can("data:export");

  const download = async (target: ExportTarget) => {
    if (!property) return;
    setDownloading(target.key);
    setError("");
    try {
      const res = await fetch(
        `${API_URL}/properties/${property.id}/${target.path}`,
        {
          credentials: "include",
          headers: { "X-Requested-With": "propertyos" },
        },
      );
      if (!res.ok) {
        throw new Error(
          res.status === 403
            ? "Only the owner can export this property's data."
            : `The ${target.label.toLowerCase()} export failed. Try again.`,
        );
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `${property.slug || "property"}-${target.filename}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorText(err, "The export failed. Try again."));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Export"
        description="Your data is yours. Download it for your accountant, as a backup, or if you ever move."
      />
      <Notice tone="info" className="mb-4">
        {allowed
          ? "Every download is recorded in the activity log."
          : "Only the owner can export data. Ask the owner if you need a file."}
      </Notice>
      {error && (
        <Notice tone="critical" className="mb-4">
          {error}
        </Notice>
      )}
      <Panel flush>
        <ul className="divide-y divide-border">
          {TARGETS.map((t) => (
            <li
              key={t.key}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 md:px-5"
            >
              <div className="min-w-0 flex-1 basis-60">
                <h2 className="font-medium">{t.label}</h2>
                <p className="text-sm text-muted">{t.description}</p>
              </div>
              <Button
                variant="secondary"
                icon={<Download size={16} aria-hidden />}
                loading={downloading === t.key}
                disabled={!allowed || !property || downloading !== null}
                onClick={() => download(t)}
                aria-label={`Download ${t.label.toLowerCase()}`}
              >
                Download
              </Button>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
