import type { Metadata } from 'next';
import Link from 'next/link';
import LegalShell from '../../../components/marketing/legal-shell';

export const metadata: Metadata = {
  title: 'Cookie Policy',
  description: 'How Property OS uses cookies and local storage. We use only essential storage, with no advertising or tracking cookies.',
  alternates: { canonical: '/legal/cookies' },
};

const h2 = 'text-lg font-semibold text-slate-900 pt-2';

export default function CookiesPage() {
  return (
    <LegalShell title="Cookie Policy" updated="[Insert date]">
      <p>
        This Cookie Policy explains how Property OS uses cookies and similar browser storage. We keep this simple: we use
        only essential storage needed to run the Service. We do not use advertising, profiling or cross-site tracking
        cookies.
      </p>

      <h2 className={h2}>1. What we use</h2>
      <ul className="list-disc pl-5 space-y-1">
        <li>
          <strong>Authentication tokens</strong> (local storage): keep you signed in to your account between page loads.
        </li>
        <li>
          <strong>Preferences</strong> (local storage): remember settings such as your theme (light/dark), your selected
          property, and whether you have dismissed the cookie notice.
        </li>
      </ul>
      <p>
        These are strictly necessary for the Service to function, so they do not require consent under POPIA. We show a
        brief notice for transparency.
      </p>

      <h2 className={h2}>2. What we do not use</h2>
      <ul className="list-disc pl-5 space-y-1">
        <li>No advertising or marketing cookies.</li>
        <li>No cross-site tracking or profiling.</li>
        <li>No selling of data to third parties.</li>
      </ul>

      <h2 className={h2}>3. Third-party services</h2>
      <p>
        Some integrated providers (for example payment gateways during checkout) may set their own cookies on their own
        pages, governed by their policies. [List any analytics or monitoring tools here if you add them later, and update
        this section accordingly.]
      </p>

      <h2 className={h2}>4. Managing storage</h2>
      <p>
        You can clear cookies and local storage in your browser settings at any time. Clearing authentication storage will
        sign you out.
      </p>

      <h2 className={h2}>5. More information</h2>
      <p>
        See our{' '}
        <Link href="/legal/privacy" className="text-primary hover:underline">Privacy Policy</Link> for how we handle
        personal information, or contact [privacy@yourdomain.co.za].
      </p>
    </LegalShell>
  );
}
