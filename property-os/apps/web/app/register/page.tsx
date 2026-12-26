'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../lib/auth-context';
import { Button, Field, Input, Notice } from '../components/ui';
import AuthShell from '../components/marketing/auth-shell';
import GoogleButton from '../components/marketing/google-button';

const PLAN_NAMES: Record<string, string> = {
  starter: 'Starter',
  professional: 'Professional',
  business: 'Business',
};

function rememberPlan(plan: string) {
  try {
    localStorage.setItem('pos_intended_plan', plan);
  } catch {
    // Storage can be blocked; the plan is also sent with the sign-up.
  }
}

function RegisterForm() {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState<{ password?: string; terms?: string }>({});
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const planParam = (searchParams.get('plan') || '').toLowerCase();
  const planName = PLAN_NAMES[planParam];

  const update = (field: keyof typeof form, value: string) => setForm((f) => ({ ...f, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const problems: { password?: string; terms?: string } = {};
    if (form.password.length < 8) problems.password = 'Use at least 8 characters.';
    if (!acceptedTerms) problems.terms = 'Tick the box to agree to the Terms of Service and Privacy Policy.';
    setFieldError(problems);
    if (problems.password || problems.terms) return;

    setLoading(true);
    try {
      if (planName) rememberPlan(planParam);
      await register({ ...form, acceptTerms: acceptedTerms, plan: planParam || undefined });
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'We could not create your account. Please try again.');
    }
    setLoading(false);
  };

  return (
    <AuthShell
      title="Create your account"
      description={planName ? `Your 14-day free trial of ${planName} starts now. No card needed.` : 'Start your 14-day free trial. No card needed.'}
      footer={<>Already have an account? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Notice tone="critical">{error}</Notice>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="First name">
            <Input name="firstName" autoComplete="given-name" required value={form.firstName} onChange={(e) => update('firstName', e.target.value)} />
          </Field>
          <Field label="Last name">
            <Input name="lastName" autoComplete="family-name" required value={form.lastName} onChange={(e) => update('lastName', e.target.value)} />
          </Field>
        </div>

        <Field label="Email">
          <Input
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={form.email}
            onChange={(e) => update('email', e.target.value)}
          />
        </Field>

        <Field label="Password" hint="At least 8 characters." error={fieldError.password}>
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={form.password}
            onChange={(e) => update('password', e.target.value)}
          />
        </Field>

        <div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              aria-describedby={fieldError.terms ? 'terms-error' : undefined}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span className="text-sm">
              I agree to the{' '}
              <Link href="/legal/terms" target="_blank" className="font-medium text-primary hover:underline">Terms of Service</Link>{' '}
              and{' '}
              <Link href="/legal/privacy" target="_blank" className="font-medium text-primary hover:underline">Privacy Policy</Link>.
            </span>
          </label>
          {fieldError.terms && <p id="terms-error" role="alert" className="text-sm text-critical">{fieldError.terms}</p>}
        </div>

        <Button type="submit" loading={loading} className="w-full">
          {planName ? 'Start free trial' : 'Create account'}
        </Button>

        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
          <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
        </div>

        <GoogleButton label="Sign up with Google" onBeforeRedirect={() => planName && rememberPlan(planParam)} />
        <p className="text-center text-xs text-muted">
          Signing up with Google means you also agree to our{' '}
          <Link href="/legal/terms" target="_blank" className="text-primary hover:underline">Terms</Link> and{' '}
          <Link href="/legal/privacy" target="_blank" className="text-primary hover:underline">Privacy Policy</Link>.
        </p>
      </form>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
