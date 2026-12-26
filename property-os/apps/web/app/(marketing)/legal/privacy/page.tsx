import type { Metadata } from 'next';
import Link from 'next/link';
import LegalShell from '../../../components/marketing/legal-shell';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How Property OS collects, uses and protects personal information in line with POPIA.',
  alternates: { canonical: '/legal/privacy' },
};

const h2 = 'text-lg font-semibold text-slate-900 pt-2';

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated="[Insert date]">
      <p>
        This Privacy Policy explains how [Company Name] (Pty) Ltd (&ldquo;Property OS&rdquo;, &ldquo;we&rdquo;) handles
        personal information in line with the Protection of Personal Information Act, 2013 (POPIA). It covers the personal
        information of the account holders and staff who use our platform (where we are the{' '}
        <strong>responsible party</strong>).
      </p>
      <p>
        Separately, when we process your guests&apos; personal information on behalf of a Property using our platform, that
        Property is the <strong>responsible party</strong> and we act as its <strong>operator</strong>. That processing is
        governed by our{' '}
        <Link href="/legal/operator-agreement" className="text-primary hover:underline">Operator Agreement</Link>.
      </p>

      <h2 className={h2}>1. Information Officer</h2>
      <p>
        Our Information Officer is [Information Officer name], contactable at [privacy@yourdomain.co.za],
        [telephone number], [postal address]. You may contact the Information Officer about any privacy matter or to
        exercise your rights. [Our Information Officer is / will be registered with the Information Regulator of South
        Africa.]
      </p>

      <h2 className={h2}>2. Information we collect</h2>
      <ul className="list-disc pl-5 space-y-1">
        <li>Account details: name, email, password (hashed), and the Property you manage.</li>
        <li>Billing details needed to operate your subscription.</li>
        <li>Usage and device data such as log data, IP address and actions taken in the platform.</li>
        <li>Communications you send us (support requests, emails).</li>
      </ul>

      <h2 className={h2}>3. How and why we use it</h2>
      <p>We process personal information to:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>provide, secure and support the Service;</li>
        <li>manage your account, trial and subscription;</li>
        <li>comply with legal obligations (including tax and POPIA); and</li>
        <li>improve the Service and communicate important updates.</li>
      </ul>
      <p>
        We rely on lawful bases under POPIA including performance of our contract with you, our legitimate interests, legal
        obligations, and your consent where required.
      </p>

      <h2 className={h2}>4. Sharing and operators (sub-processors)</h2>
      <p>
        We share personal information with trusted service providers who process it on our behalf under appropriate
        safeguards, including:
      </p>
      <ul className="list-disc pl-5 space-y-1">
        <li>[Hosting / cloud infrastructure provider]</li>
        <li>Resend (transactional email delivery)</li>
        <li>PayFast and other payment providers (payment processing)</li>
        <li>[Accounting integration providers, e.g. Xero / Sage / QuickBooks]</li>
        <li>[Error monitoring / analytics provider]</li>
      </ul>
      <p>We do not sell personal information.</p>

      <h2 className={h2}>5. Cross-border transfers</h2>
      <p>
        We aim to host data in South Africa. Where a service provider processes data outside South Africa, we only do so
        where POPIA permits — for example where the recipient is subject to laws or binding agreements providing an
        adequate level of protection, or where you have consented. See our provider list above for where processing may
        occur. [Specify the countries/regions involved for your chosen providers.]
      </p>

      <h2 className={h2}>6. Retention</h2>
      <p>
        We keep personal information only as long as necessary for the purposes above or as required by law (for example,
        tax and accounting records are typically retained for [5] years). When no longer needed, we delete or de-identify
        it. You can export your data before closing your account.
      </p>

      <h2 className={h2}>7. Your rights as a data subject</h2>
      <p>Under POPIA you have the right to:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>be told what personal information we hold and request access to it;</li>
        <li>ask us to correct or delete personal information that is inaccurate or no longer needed;</li>
        <li>object to processing in certain circumstances and withdraw consent;</li>
        <li>not be subject to a decision based solely on automated processing; and</li>
        <li>
          complain to the Information Regulator (South Africa) at{' '}
          <span className="whitespace-nowrap">enquiries@inforegulator.org.za</span> or{' '}
          <span className="whitespace-nowrap">POPIAComplaints@inforegulator.org.za</span>.
        </li>
      </ul>
      <p>To exercise any right, contact our Information Officer above.</p>

      <h2 className={h2}>8. Security</h2>
      <p>
        We take reasonable technical and organisational measures to protect personal information, including encryption in
        transit, hashed passwords, access controls and audit logging. No system is perfectly secure; we will notify you and
        the Regulator of a reportable breach as required by POPIA.
      </p>

      <h2 className={h2}>9. Cookies</h2>
      <p>
        We use only essential cookies and local storage. See our{' '}
        <Link href="/legal/cookies" className="text-primary hover:underline">Cookie Policy</Link> for details.
      </p>

      <h2 className={h2}>10. Changes</h2>
      <p>
        We may update this Policy and will post the updated version here with a new &ldquo;last updated&rdquo; date.
      </p>

      <h2 className={h2}>11. Contact</h2>
      <p>Information Officer: [Information Officer name], [privacy@yourdomain.co.za].</p>
    </LegalShell>
  );
}
