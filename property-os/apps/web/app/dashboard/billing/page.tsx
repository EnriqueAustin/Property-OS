'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Wallet,
  AlertTriangle,
  CheckCircle,
  Clock,
  Loader2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';

interface UsageRow {
  key: 'properties' | 'rooms' | 'staff' | 'channels';
  usage: number;
  limit: number;
}

interface SubscriptionView {
  plan: { code: string; name: string; amountCents: number };
  status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'suspended';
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
  properties: 'Properties',
  rooms: 'Rooms',
  staff: 'Staff seats',
  channels: 'Channel connections',
};

const STATUS_BADGE: Record<string, string> = {
  trialing: 'bg-blue-50 text-blue-700',
  active: 'bg-green-50 text-green-700',
  past_due: 'bg-amber-50 text-amber-700',
  cancelled: 'bg-slate-100 text-slate-600',
  suspended: 'bg-red-50 text-red-700',
};

export default function BillingPage() {
  const searchParams = useSearchParams();
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [s, p] = await Promise.all([
        api.get<SubscriptionView>('/billing/subscription'),
        api.get<PlanOption[]>('/billing/plans'),
      ]);
      setSub(s);
      setPlans(p);
    } catch (err: any) {
      setError(err.message || 'Failed to load billing');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const checkout = async (planCode: string) => {
    setBusyPlan(planCode);
    setError('');
    try {
      const res = await api.post<{ redirectUrl: string }>('/billing/checkout', {
        planCode,
      });
      if (res?.redirectUrl) {
        window.location.href = res.redirectUrl;
      } else {
        setError('Could not start checkout');
        setBusyPlan(null);
      }
    } catch (err: any) {
      setError(err.message || 'Checkout failed');
      setBusyPlan(null);
    }
  };

  const cancel = async () => {
    if (!confirm('Cancel your subscription? Your account stays active until the end of the current period.')) {
      return;
    }
    setCancelling(true);
    setError('');
    try {
      await api.post('/billing/cancel');
      await load();
    } catch (err: any) {
      setError(err.message || 'Cancel failed');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-primary" size={28} />
      </div>
    );
  }

  const checkoutStatus = searchParams.get('checkout');

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
          <Wallet size={20} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Billing & Subscription</h1>
          <p className="text-sm text-muted">Manage your PropertyOS plan and usage</p>
        </div>
      </div>

      {checkoutStatus === 'success' && (
        <div className="p-4 rounded-lg bg-green-50 text-green-700 text-sm flex items-center gap-2">
          <CheckCircle size={16} /> Thanks! Your payment is being confirmed — your plan will
          update shortly.
        </div>
      )}
      {checkoutStatus === 'cancelled' && (
        <div className="p-4 rounded-lg bg-slate-100 text-slate-600 text-sm">
          Checkout was cancelled. You can choose a plan again below.
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-50 text-red-700 text-sm flex items-center gap-2">
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {/* Dunning banners */}
      {sub?.status === 'past_due' && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-center gap-2">
          <AlertTriangle size={18} />
          <span>
            Your last payment did not go through. Please choose a plan below to keep your
            account active and avoid suspension.
          </span>
        </div>
      )}
      {sub?.status === 'suspended' && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm flex items-center gap-2">
          <AlertTriangle size={18} />
          <span>
            Your account is suspended due to an unpaid subscription. Changes are blocked
            until you settle your subscription below. Your data is safe.
          </span>
        </div>
      )}

      {/* Current plan */}
      {sub && (
        <div className="bg-white rounded-2xl border border-border p-6">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-semibold">{sub.plan.name} plan</h2>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-full capitalize ${
                    STATUS_BADGE[sub.status] || 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {sub.status.replace('_', ' ')}
                </span>
              </div>
              <p className="text-sm text-muted mt-1">
                {sub.amountCents > 0
                  ? `${formatCurrency(sub.amountCents / 100)} / month`
                  : 'No charge during trial'}
              </p>
              {sub.status === 'trialing' && sub.trialDaysRemaining !== null && (
                <p className="text-sm text-blue-600 mt-2 flex items-center gap-1.5">
                  <Clock size={14} />
                  {sub.trialDaysRemaining} day{sub.trialDaysRemaining === 1 ? '' : 's'} left
                  in your trial
                  {sub.trialEndsAt ? ` (ends ${formatDate(String(sub.trialEndsAt).slice(0, 10))})` : ''}
                </p>
              )}
              {sub.status === 'active' && sub.currentPeriodEnd && (
                <p className="text-sm text-muted mt-2">
                  Renews {formatDate(String(sub.currentPeriodEnd).slice(0, 10))}
                </p>
              )}
            </div>
            {(sub.status === 'active' || sub.status === 'trialing') && (
              <button
                onClick={cancel}
                disabled={cancelling}
                className="px-3 py-2 text-sm font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50"
              >
                {cancelling ? 'Cancelling…' : 'Cancel subscription'}
              </button>
            )}
          </div>

          {/* Usage bars */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {sub.usage.map((row) => {
              const pct =
                row.limit > 0 ? Math.min(100, Math.round((row.usage / row.limit) * 100)) : 0;
              const over = row.usage >= row.limit;
              return (
                <div key={row.key}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-slate-600">{USAGE_LABELS[row.key]}</span>
                    <span className={over ? 'text-red-600 font-medium' : 'text-slate-500'}>
                      {row.usage} / {row.limit}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-primary'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Plan options */}
      <div>
        <h2 className="text-lg font-semibold mb-3">
          {sub?.status === 'active' ? 'Change plan' : 'Choose a plan'}
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {plans.map((plan) => {
            const current = sub?.plan.code === plan.code && sub?.status === 'active';
            return (
              <div
                key={plan.code}
                className={`bg-white rounded-2xl border p-5 flex flex-col ${
                  current ? 'border-primary ring-1 ring-primary' : 'border-border'
                }`}
              >
                <h3 className="font-semibold">{plan.name}</h3>
                <p className="text-2xl font-bold mt-1">
                  {formatCurrency(plan.amountCents / 100)}
                  <span className="text-sm font-normal text-muted"> /mo</span>
                </p>
                <ul className="mt-4 space-y-1.5 text-sm text-slate-600 flex-1">
                  <li>{plan.limits.properties} propert{plan.limits.properties === 1 ? 'y' : 'ies'}</li>
                  <li>{plan.limits.rooms} rooms</li>
                  <li>{plan.limits.staff} staff seats</li>
                  <li>{plan.limits.channels} channel connections</li>
                </ul>
                <button
                  onClick={() => checkout(plan.code)}
                  disabled={busyPlan !== null || current}
                  className={`mt-4 w-full py-2.5 text-sm font-medium rounded-lg disabled:opacity-50 ${
                    current
                      ? 'bg-slate-100 text-slate-500'
                      : 'text-white bg-primary hover:bg-primary/90'
                  }`}
                >
                  {current
                    ? 'Current plan'
                    : busyPlan === plan.code
                    ? 'Redirecting…'
                    : sub?.status === 'active'
                    ? 'Switch to this plan'
                    : 'Subscribe'}
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted mt-3">
          Payments are processed securely by PayFast. You can cancel anytime.
        </p>
      </div>
    </div>
  );
}
