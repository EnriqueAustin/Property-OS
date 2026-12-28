import type { Metadata } from 'next';
import { COMPANY } from '../../../lib/company';
import Link from 'next/link';
import LegalShell from '../../../components/marketing/legal-shell';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'The terms governing use of the Property OS platform by South African accommodation providers.',
  alternates: { canonical: '/legal/terms' },
};

const h2 = 'text-lg font-semibold text-ink pt-2';

export default function TermsPage() {
  return (
    <LegalShell title="Terms of Service" updated={COMPANY.legalPagesUpdated}>
      <p>
        These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of the Property OS platform, websites
        and services (the &ldquo;Service&rdquo;), operated by {COMPANY.name}, registration number
        {COMPANY.registration}, of {COMPANY.address} (&ldquo;Property OS&rdquo;, &ldquo;we&rdquo;,
        &ldquo;us&rdquo;). By creating an account or using the Service you agree to these Terms.
      </p>

      <h2 className={h2}>1. Who may use the Service</h2>
      <p>
        You must be at least 18 years old and authorised to act for the accommodation business (the &ldquo;Property&rdquo;)
        you register. You are responsible for all activity under your account and for keeping your credentials secure.
      </p>

      <h2 className={h2}>2. Free trial and subscriptions</h2>
      <p>
        We offer a 14-day free trial on all plans, with no payment card required to start. After the trial, continued use
        requires a paid subscription at the plan prices then published on our pricing page. Prices are in South African
        Rand (ZAR) and exclude VAT unless stated otherwise. Subscriptions renew monthly until cancelled. Fees already paid
        are non-refundable except where required by law.
      </p>

      <h2 className={h2}>3. Plan limits</h2>
      <p>
        Each plan includes limits on properties, rooms, staff seats and channel connections as described on the pricing
        page. We may enforce these limits and ask you to upgrade if you exceed them.
      </p>

      <h2 className={h2}>4. Your content and guest data</h2>
      <p>
        You retain ownership of the data you and your guests put into the Service. Where we process personal information of
        your guests on your behalf, you are the <strong>responsible party</strong> and we act as your{' '}
        <strong>operator</strong> under the Protection of Personal Information Act, 2013 (POPIA). That processing is
        governed by our{' '}
        <Link href="/legal/operator-agreement" className="text-primary hover:underline">Operator Agreement</Link>, which
        forms part of these Terms. You are responsible for having a lawful basis to collect and share guest information
        with us.
      </p>

      <h2 className={h2}>5. Acceptable use</h2>
      <p>You agree not to misuse the Service, including by:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>attempting to access data belonging to other customers or their guests;</li>
        <li>uploading unlawful, infringing or malicious content;</li>
        <li>interfering with or probing the security of the Service; or</li>
        <li>using the Service to send spam or unlawful communications.</li>
      </ul>

      <h2 className={h2}>6. Payments to you</h2>
      <p>
        The Service helps you collect payments from your guests via third-party providers such as PayFast, EFT and
        SnapScan. Those payments flow between you and your guests; we are not a party to them and do not hold guest funds.
        You are responsible for your own merchant agreements, settlement, chargebacks, refunds and tax.
      </p>

      <h2 className={h2}>7. Third-party services</h2>
      <p>
        The Service integrates with third parties (for example payment gateways, email delivery, accounting software and
        OTA calendars). Your use of those services is subject to their own terms, and we are not responsible for them.
      </p>

      <h2 className={h2}>8. Availability and support</h2>
      <p>
        We aim to keep the Service available and reliable but do not guarantee uninterrupted operation. We may update,
        suspend or discontinue features. Scheduled maintenance and factors outside our control (including connectivity and
        load-shedding) may affect availability.
      </p>

      <h2 className={h2}>9. Suspension and termination</h2>
      <p>
        You may cancel at any time from your account. We may suspend or terminate access if you breach these Terms, fail to
        pay, or use the Service unlawfully. On termination you may export your data for a reasonable period, after which it
        may be deleted in line with our retention practices.
      </p>

      <h2 className={h2}>10. Disclaimers and liability</h2>
      <p>
        The Service is provided &ldquo;as is&rdquo; to the extent permitted by law. Nothing in these Terms excludes
        liability that cannot lawfully be excluded under South African law, including under the Consumer Protection Act
        where it applies. Subject to that, our total liability arising from the Service is limited to the fees you paid in
        the three months before the event giving rise to the claim.
      </p>

      <h2 className={h2}>11. Changes to these Terms</h2>
      <p>
        We may update these Terms from time to time. We will give reasonable notice of material changes. Continued use
        after changes take effect means you accept the updated Terms.
      </p>

      <h2 className={h2}>12. Governing law</h2>
      <p>
        These Terms are governed by the laws of the Republic of South Africa, and the courts of South Africa have
        jurisdiction.
      </p>

      <h2 className={h2}>13. Contact</h2>
      <p>
        Questions about these Terms: {COMPANY.legalEmail}. See also our{' '}
        <Link href="/legal/privacy" className="text-primary hover:underline">Privacy Policy</Link>.
      </p>
    </LegalShell>
  );
}
