"use client";

import { useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Panel,
  SkeletonRows,
  Status,
  Textarea,
} from "../../components/ui";
import type { Tone } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { plural } from "../_catalog/text";
import { useFlash } from "../_catalog/flash";
import { errorText } from "../_catalog/use-load";

type ReviewStatus = "pending" | "published" | "hidden";

interface Review {
  id: string;
  overall_rating: number;
  cleanliness_rating: number | null;
  comfort_rating: number | null;
  location_rating: number | null;
  value_rating: number | null;
  service_rating: number | null;
  comment: string | null;
  owner_response: string | null;
  status: ReviewStatus;
  created_at: string;
  guest?: { first_name: string; last_name: string };
  booking?: { reference_number: string };
}

interface Summary {
  totalReviews: number;
  averageOverall: number;
  averageCleanliness: number;
  averageComfort: number;
  averageLocation: number;
  averageValue: number;
  averageService: number;
}

const STATE: Record<ReviewStatus, [string, Tone]> = {
  pending: ["Waiting for you", "attention"],
  published: ["On your booking page", "positive"],
  hidden: ["Hidden", "neutral"],
};

const FILTERS: [ReviewStatus | "all", string][] = [
  ["all", "All"],
  ["pending", "Waiting for you"],
  ["published", "On your page"],
  ["hidden", "Hidden"],
];

function Stars({ rating }: { rating: number }) {
  return (
    <span
      role="img"
      aria-label={`${rating} out of 5`}
      className="inline-flex gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={16}
          aria-hidden
          className={i <= rating ? "fill-primary text-primary" : "text-border"}
        />
      ))}
    </span>
  );
}

export default function ReviewsPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const canManage = can("bookings:manage");
  const flash = useFlash();
  const [filter, setFilter] = useState<ReviewStatus | "all">("all");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [replying, setReplying] = useState<Review | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!propertyId) return;
    try {
      const [list, sum] = await Promise.all([
        api.get<{ data: Review[] } | Review[]>(
          `/properties/${propertyId}/reviews${filter !== "all" ? `?status=${filter}` : ""}`,
        ),
        api.get<Summary>(`/properties/${propertyId}/reviews/summary`),
      ]);
      setReviews(Array.isArray(list) ? list : (list.data ?? []));
      setSummary(sum);
      setError("");
    } catch (err) {
      setError(errorText(err, "Reviews did not load."));
    }
  }, [propertyId, filter]);

  useEffect(() => {
    setReviews(null);
    void load();
  }, [load]);

  const setStatus = async (r: Review, status: "published" | "hidden") => {
    setBusy(r.id);
    try {
      await api.patch(`/properties/${propertyId}/reviews/${r.id}/status`, {
        status,
      });
      await load();
      flash.show(
        status === "published"
          ? "The review is now on your booking page."
          : "The review is hidden from your booking page.",
      );
    } catch (err) {
      flash.show(errorText(err, "That did not save. Try again."), "critical");
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (!replying) return;
    setBusy(replying.id);
    try {
      await api.patch(
        `/properties/${propertyId}/reviews/${replying.id}/respond`,
        { response: reply.trim() },
      );
      setReplying(null);
      setReply("");
      await load();
      flash.show("Your reply was saved.");
    } catch (err) {
      flash.show(
        errorText(err, "Your reply was not saved. Try again."),
        "critical",
      );
    } finally {
      setBusy(null);
    }
  };

  const averages: [string, number][] = summary
    ? [
        ["Cleanliness", summary.averageCleanliness],
        ["Comfort", summary.averageComfort],
        ["Location", summary.averageLocation],
        ["Value", summary.averageValue],
        ["Service", summary.averageService],
      ]
    : [];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Reviews"
        description="What guests said after their stay. Only reviews you publish show on your booking page."
      />
      {flash.notice}
      {summary && summary.totalReviews > 0 && (
        <Panel className="mb-6">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Stars rating={Math.round(summary.averageOverall ?? 0)} />
            <span className="font-medium tabular">
              {(summary.averageOverall ?? 0).toFixed(1)} out of 5
            </span>
            <span className="text-muted">
              from {plural(summary.totalReviews, "review")}
            </span>
          </p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {averages.map(([name, value]) => (
              <div key={name} className="flex gap-1.5">
                <dt className="text-muted">{name}</dt>
                <dd className="tabular font-medium">
                  {(value ?? 0).toFixed(1)}
                </dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      <div
        role="group"
        aria-label="Show reviews"
        className="mb-4 flex flex-wrap gap-2"
      >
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
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !reviews ? (
          <SkeletonRows rows={3} />
        ) : reviews.length === 0 ? (
          <EmptyState
            title={filter === "all" ? "No reviews yet" : "No reviews here"}
          >
            {filter === "all"
              ? "Guests are asked for a review after they check out. Their answers appear here for you to publish."
              : "Try a different filter."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {reviews.map((r) => {
              const [label, tone] = STATE[r.status];
              const name = r.guest
                ? `${r.guest.first_name} ${r.guest.last_name}`
                : "A guest";
              return (
                <li key={r.id} className="px-4 py-4 md:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Stars rating={r.overall_rating} />
                      <span className="font-medium">{name}</span>
                    </div>
                    <Status value={r.status} label={label} tone={tone} />
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {r.booking?.reference_number
                      ? `Booking ${r.booking.reference_number} · `
                      : ""}
                    {formatDate(r.created_at.slice(0, 10))}
                  </p>
                  {r.comment && <p className="mt-2 text-sm">{r.comment}</p>}
                  {r.owner_response && (
                    <div className="mt-3 rounded-md bg-sunken px-3 py-2 text-sm">
                      <p className="font-medium">Your reply</p>
                      <p>{r.owner_response}</p>
                    </div>
                  )}
                  {canManage && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {r.status !== "published" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy === r.id}
                          onClick={() => setStatus(r, "published")}
                        >
                          Show on my page
                        </Button>
                      )}
                      {r.status !== "hidden" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy === r.id}
                          onClick={() => setStatus(r, "hidden")}
                        >
                          Hide
                        </Button>
                      )}
                      {!r.owner_response && (
                        <Button
                          size="sm"
                          variant="quiet"
                          onClick={() => {
                            setReplying(r);
                            setReply("");
                          }}
                        >
                          Reply
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Dialog
        open={!!replying}
        onClose={() => setReplying(null)}
        title={
          replying
            ? `Reply to ${replying.guest?.first_name ?? "this guest"}`
            : ""
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setReplying(null)}>
              Cancel
            </Button>
            <Button
              loading={busy === replying?.id}
              disabled={!reply.trim()}
              onClick={send}
            >
              Save reply
            </Button>
          </>
        }
      >
        <Field
          label="Your reply"
          hint="Guests can read this next to their review."
        >
          <Textarea
            rows={5}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}
