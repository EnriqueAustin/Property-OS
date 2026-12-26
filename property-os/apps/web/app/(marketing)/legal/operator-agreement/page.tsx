import type { Metadata } from 'next';
import Link from 'next/link';
import LegalShell from '../../../components/marketing/legal-shell';

export const metadata: Metadata = {
  title: 'Operator Agreement (POPIA)',
  description:
    'The POPIA section 21 operator agreement under which Property OS processes guest personal information on behalf of each Property as responsible party.',
  alternates: { canonical: '/legal/operator-agreement' },
};

const h2 = 'text-lg font-semibold text-slate-900 pt-2';

export default function OperatorAgreementPage() {
  return (
    <LegalShell title="Operator Agreement (POPIA s21)" updated="[Insert date]">
      <p>
        This Operator Agreement (the &ldquo;Agreement&rdquo;) is entered into between the accommodation business using the
        platform (the &ldquo;Property&rdquo;, acting as the <strong>responsible party</strong>) and [Company Name] (Pty)
        Ltd (&ldquo;Property OS&rdquo;, acting as the <strong>operator</strong>) under section 21 of the Protection of
        Personal Information Act, 2013 (POPIA). It governs our processing of personal information relating to the
        Property&apos;s guests and contacts (&ldquo;Guest Data&rdquo;) and forms part of our{' '}
        <Link href="/legal/terms" className="text-primary hover:underline">Terms of Service</Link>.
      </p>

      <h2 className={h2}>1. Roles</h2>
      <p>
        The Property is the responsible party and determines the purpose and means of processing Guest Data. Property OS is
        the operator and processes Guest Data only for the Property, on its documented instructions (including as set out
        in the Terms and in the platform&apos;s configuration).
      </p>

      <h2 className={h2}>2. Scope and nature of processing</h2>
      <ul className="list-disc pl-5 space-y-1">
        <li><strong>Purpose:</strong> enabling bookings, payments, guest communication, reporting and related hospitality operations.</li>
        <li><strong>Categories of data subjects:</strong> the Property&apos;s guests and booking contacts.</li>
        <li>
          <strong>Categories of Guest Data:</strong> names, contact details, booking details, ID / passport numbers where
          collected for the guest register, special requests, and payment-related metadata.
        </li>
        <li><strong>Duration:</strong> for the term of the Property&apos;s subscription and any agreed retention period.</li>
      </ul>

      <h2 className={h2}>3. Operator obligations (POPIA s21)</h2>
      <p>As operator, Property OS will:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>process Guest Data only with the knowledge or authorisation of the Property;</li>
        <li>treat Guest Data as confidential and not disclose it unless required by law or in the course of the Service;</li>
        <li>
          establish and maintain the security measures referred to in section 19 of POPIA (see clause 5) and comply with
          section 21; and
        </li>
        <li>
          notify the Property immediately where there are reasonable grounds to believe Guest Data has been accessed or
          acquired by an unauthorised person, so the Property can meet its section 22 notification duties.
        </li>
      </ul>

      <h2 className={h2}>4. Property obligations</h2>
      <p>
        The Property warrants that it has a lawful basis to collect Guest Data and to provide it to Property OS, that it has
        given guests the required notifications, and that its instructions comply with POPIA.
      </p>

      <h2 className={h2}>5. Security measures</h2>
      <p>Property OS maintains appropriate, reasonable technical and organisational measures, including:</p>
      <ul className="list-disc pl-5 space-y-1">
        <li>encryption of data in transit (TLS) and encryption at rest of sensitive credentials;</li>
        <li>hashed account passwords and role-based access controls with least privilege;</li>
        <li>tenant isolation so each Property can only access its own data;</li>
        <li>audit logging of material changes;</li>
        <li>regular backups; and</li>
        <li>periodic review of these measures as risks and the platform evolve.</li>
      </ul>

      <h2 className={h2}>6. Sub-operators (sub-processors)</h2>
      <p>
        The Property authorises Property OS to engage sub-operators to process Guest Data, subject to written terms no less
        protective than this Agreement. Current sub-operators include:
      </p>
      <ul className="list-disc pl-5 space-y-1">
        <li>[Hosting / cloud infrastructure provider] — hosting and storage</li>
        <li>Resend — transactional email delivery</li>
        <li>PayFast [and other payment providers] — payment processing</li>
        <li>[Accounting integration providers, e.g. Xero / Sage / QuickBooks] — accounting sync (where enabled)</li>
        <li>[Error monitoring / analytics provider] — reliability and monitoring</li>
      </ul>
      <p>We will give reasonable notice of any new sub-operator so the Property may object on reasonable grounds.</p>

      <h2 className={h2}>7. Cross-border processing</h2>
      <p>
        Where a sub-operator processes Guest Data outside South Africa, Property OS will ensure this is permitted under
        section 72 of POPIA, including through adequate protection or appropriate contractual safeguards.
        [Specify countries/regions for your chosen providers.]
      </p>

      <h2 className={h2}>8. Assistance to the responsible party</h2>
      <p>
        Property OS will provide reasonable assistance to the Property for data-subject requests (access, correction,
        deletion), security, breach notification and any required assessments, using the tools available in the platform
        (including guest data export and erasure).
      </p>

      <h2 className={h2}>9. Return or deletion of Guest Data</h2>
      <p>
        On termination, or on the Property&apos;s request, Property OS will delete or return Guest Data within a reasonable
        period, except where retention is required by law.
      </p>

      <h2 className={h2}>10. Liability and governing law</h2>
      <p>
        This Agreement is subject to the liability provisions of the Terms and is governed by the laws of the Republic of
        South Africa.
      </p>

      <h2 className={h2}>11. Acceptance</h2>
      <p>
        By accepting the Terms and using the platform to process Guest Data, the Property enters into this Operator
        Agreement. A countersigned copy is available on request at [privacy@yourdomain.co.za].
      </p>
    </LegalShell>
  );
}
