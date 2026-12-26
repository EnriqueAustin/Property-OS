'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { requiredPermissionFor } from '../lib/route-permissions';
import { useAuth } from '../lib/auth-context';
import { Sidebar } from '../components/sidebar';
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
        <button
          onClick={() => window.location.reload()}
          className="min-h-11 px-5 rounded-lg bg-primary text-white text-sm font-medium"
        >
          Try again
        </button>
      </main>
    );
  }

  if (!user || properties.length === 0) return null;

  const required = requiredPermissionFor(pathname || '');
  const denied = !!required && !permissionsLoading && !can(required);

  return (
    <div className="min-h-screen bg-bg">
      <ImpersonationBanner />
      <Sidebar />
      <main className="lg:ml-64 p-6 pt-6 sm:pt-16 lg:pt-6 pb-20 sm:pb-6">
        <EmailVerificationBanner />
        {permissionsLoading && required ? null : denied ? (
          <div className="max-w-md mx-auto mt-24 text-center">
            <h1 className="text-xl font-semibold mb-2">You don&apos;t have access</h1>
            <p className="text-sm text-muted mb-6">
              Your role doesn&apos;t include permission to view this page. Ask a property owner or manager if you need access.
            </p>
            <Link href="/dashboard" className="text-primary hover:underline text-sm">Back to dashboard</Link>
          </div>
        ) : (
          children
        )}
      </main>
      <HelpPanel />
    </div>
  );
}
