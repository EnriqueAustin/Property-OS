"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Button,
  ErrorState,
  Notice,
  PageHeader,
  Panel,
  Skeleton,
  Status,
} from "../../components/ui";
import type { Tone } from "../../components/ui";
import { api } from "../../lib/api";
import { useFeatures } from "../../lib/features";
import { formatCurrency, formatDate } from "../../lib/format";
import { ConfirmDialog } from "../_catalog/confirm-dialog";
import { errorText } from "../_catalog/use-load";
import { useLoad } from "../_catalog/use-load";

interface UsageRow {
  key: "properties" | "rooms" | "staff" | "channels";
  usage: number;
  limit: number;
}

interface SubscriptionView {
  plan: { code: string; name: string; amountCents: number };
  status: "trialing" | "active" | "past_due" | "cancelled" | "suspended";
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  currentPeriodEnd: string | null;
  amountCents: number;
  usage: UsageRow[];
}

interface PlanOption {
  code: string;
  name: string;
  amountCents: number;
  limits: Record<string, number>;
}

const USAGE_LABELS: Record<string, string> = {
  properties: "Properties",
  rooms: "Rooms",
  staff: "Staff seats",
  channels: "Channel connections",
};

const STATUS: Record<SubscriptionView["status"], [string, Tone]> = {
  trialing: ["Free trial", "info"],
  active: ["Active", "positive"],
  past_due: ["Payment failed", "attention"],
  cancelled: ["Cancelled", "neutral"],
  suspended: ["Suspended", "critical"],
};

const day = (iso: string) => formatDate(String(iso).slice(0, 10));

export default function BillingPage() {
  const checkoutStatus = useSearchParams().get("checkout");
  const { data, error, loading, retry, reload } = useLoad(async () => {
    const [sub, plans] = await Promise.all([
      api.get<SubscriptionView>("/billing/subscription"),
      api.get<PlanOption[]>("/billing/plans"),
    ]);
    return { sub, plans };
  });
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [actionError, setActionError] = useState("");

  const checkout = async (planCode: string) => {
    setBusyPlan(planCode);
    setActionError("");
    try {
      const res = await api.post<{ redirectUrl: string }>("/billing/checkout", {
        planCode,
      });
      if (!res?.redirectUrl)
        throw new Error("We could not start the payment. Try again.");
      window.location.href = res.redirectUrl;
    } catch (err) {
      setActionError(
        errorText(err, "We could not start the payment. Try again."),
      );
      setBusyPlan(null);
    }
  };

  const cancel = async () => {
    setCancelling(true);
    setActionError("");
    try {
      await api.post("/billing/cancel");
      await reload();
      setAskCancel(false);
    } catch (err) {
      setActionError(
        errorText(err, "The subscription was not cancelled. Try again."),
      );
      setAskCancel(false);
    } finally {
      setCancelling(false);
    }
  };

  const canBuy = useFeatures()?.billing !== false;
  const sub = data?.sub;
  const plans = data?.plans ?? [];
  const canCancel =
    sub && (sub.status === "active" || sub.status === "trialing");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Billing"
        description="Your Property OS plan and how much of it you are using."
      />

      {checkoutStatus === "success" && (
        <Notice tone="positive">
          Thank you. Your payment is being confirmed and your plan will update
          shortly.
        </Notice>
      )}
      {checkoutStatus === "cancelled" && (
        <Notice tone="info">
          Checkout was cancelled. Nothing was charged. You can choose a plan
          again below.
        </Notice>
      )}
      {actionError && <Notice tone="critical">{actionError}</Notice>}
      {sub?.status === "past_due" && (
        <Notice tone="attention">
          Your last payment did not go through. Choose a plan below to keep your
          account active.
        </Notice>
      )}
      {sub?.status === "suspended" && (
        <Notice tone="critical">
          Your account is suspended because the subscription is unpaid. Changes
          are blocked until you pay below. Your data is safe.
        </Notice>
      )}

      {loading ? (
        <div className="space-y-4" role="status" aria-label="Loading">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : error || !sub ? (
        <Panel>
          <ErrorState message={error} onRetry={retry} />
        </Panel>
      ) : (
        <>
          <Panel
            title={`${sub.plan.name} plan`}
            actions={
              <Status
                value={sub.status}
                label={STATUS[sub.status][0]}
                tone={STATUS[sub.status][1]}
              />
            }
            description={
              sub.status === "trialing" && sub.trialDaysRemaining !== null
                ? `${sub.trialDaysRemaining} ${sub.trialDaysRemaining === 1 ? "day" : "days"} left in your trial${sub.trialEndsAt ? `, ending ${day(sub.trialEndsAt)}` : ""}.`
                : sub.status === "active" && sub.currentPeriodEnd
                  ? `${sub.amountCents > 0 ? `${formatCurrency(sub.amountCents / 100)} a month. ` : ""}Renews ${day(sub.currentPeriodEnd)}.`
                  : sub.amountCents > 0
                    ? `${formatCurrency(sub.amountCents / 100)} a month.`
                    : "No charge during the trial."
            }
          >
            <h3 className="mb-3 text-sm font-medium">What you are using</h3>
            <ul className="grid gap-4 sm:grid-cols-2">
              {sub.usage.map((row) => {
                const pct =
                  row.limit > 0
                    ? Math.min(100, Math.round((row.usage / row.limit) * 100))
                    : 0;
                const full = row.usage >= row.limit;
                return (
                  <li key={row.key}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span>{USAGE_LABELS[row.key]}</span>
                      <span
                        className={
                          full ? "font-medium text-attention-ink" : "text-muted"
                        }
                      >
                        <span className="tabular">{row.usage}</span> of{" "}
                        <span className="tabular">{row.limit}</span>
                      </span>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-sunken"
                      role="img"
                      aria-label={`${USAGE_LABELS[row.key]}: ${row.usage} of ${row.limit} used`}
                    >
                      <div
                        className={
                          full ? "h-full bg-attention" : "h-full bg-primary"
                        }
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            {canCancel && (
              <div className="mt-6 border-t border-border pt-4">
                <Button variant="secondary" onClick={() => setAskCancel(true)}>
                  Cancel subscription
                </Button>
              </div>
            )}
          </Panel>

          <Panel
            title={sub.status === "active" ? "Change plan" : "Choose a plan"}
            description={
              canBuy
                ? "Payments are processed by PayFast. You can cancel any time."
                : "Plans cannot be bought online yet. Contact support to subscribe."
            }
            flush
          >
            <ul className="divide-y divide-border">
              {plans.map((plan) => {
                const current =
                  sub.plan.code === plan.code && sub.status === "active";
                const { properties, rooms, staff, channels } = plan.limits;
                return (
                  <li
                    key={plan.code}
                    className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 md:px-5"
                  >
                    <div className="min-w-0">
                      <h3 className="font-medium">
                        {plan.name}{" "}
                        <span className="font-normal text-muted">
                          {formatCurrency(plan.amountCents / 100)} a month
                        </span>
                      </h3>
                      <p className="mt-1 text-sm text-muted">
                        {properties}{" "}
                        {properties === 1 ? "property" : "properties"}, {rooms}{" "}
                        rooms, {staff} staff seats, {channels} channel
                        connections
                      </p>
                    </div>
                    <Button
                      variant={current ? "secondary" : "primary"}
                      disabled={busyPlan !== null || current || !canBuy}
                      loading={busyPlan === plan.code}
                      onClick={() => checkout(plan.code)}
                    >
                      {current
                        ? "Your plan"
                        : sub.status === "active"
                          ? "Switch to this plan"
                          : "Subscribe"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </>
      )}

      <ConfirmDialog
        open={askCancel}
        title="Cancel your subscription?"
        confirmLabel="Cancel subscription"
        busy={cancelling}
        onConfirm={cancel}
        onClose={() => setAskCancel(false)}
      >
        Your account stays active until the end of the current period. After
        that you can no longer sign in to manage bookings.
      </ConfirmDialog>
    </div>
  );
}
