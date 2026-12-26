'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { requiredPermissionFor } from '../lib/route-permissions';
import { useAuth } from '../lib/auth-context';
import { AppShell } from '../components/shell/app-shell';
import { Button, LinkButton } from '../components/ui';
import { HelpPanel } from '../components/help-panel';
import { ImpersonationBanner } from '../admin/components/impersonation-banner';
import { EmailVerificationBanner } from '../components/email-verification-banner';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, properties, loading, can, permissionsLoading, loadError } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loadError) return;
    if (!loading && !user) {
      router.push('/login');
      return;
    }
    if (!loading && user && properties.length === 0) {
      router.push('/setup');
    }
  }, [user, properties.length, loading, loadError, router]);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (loadError) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">Your account didn&apos;t load</h1>
        <p className="text-sm text-muted max-w-sm">{loadError}</p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </main>
    );
  }

  if (!user || properties.length === 0) return null;

  const required = requiredPermissionFor(pathname || '');
  const denied = !!required && !permissionsLoading && !can(required);

  return (
    <>
      <ImpersonationBanner />
      <AppShell>
        <EmailVerificationBanner />
        {permissionsLoading && required ? null : denied ? (
          <div className="max-w-md mx-auto mt-24 text-center">
            <h1 className="text-xl font-semibold mb-2">You can&apos;t open this page</h1>
            <p className="text-sm text-muted mb-6">
              Your account isn&apos;t set up for it. The owner or manager can change that under Settings, Staff.
            </p>
            <LinkButton href="/dashboard" variant="secondary">Go to Today</LinkButton>
          </div>
        ) : (
          children
        )}
      </AppShell>
      <HelpPanel />
    </>
  );
}
