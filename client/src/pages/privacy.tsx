import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function Privacy() {
  return (
    <div className="p-4 md:p-8 space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="text-privacy-title">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mt-1">Last updated: November 2026</p>
      </div>

      <Card>
        <CardContent className="prose dark:prose-invert max-w-none p-6 text-sm leading-relaxed space-y-6">
          <section>
            <h2 className="text-lg font-semibold mt-0">1. Introduction</h2>
            <p className="text-muted-foreground">
              Eddy Out Sustainability Consulting ("we", "us", "our") is committed to protecting the privacy of our clients and users. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our carbon accounting platform. Your use of the Service is also subject to our{" "}
              <Link href="/terms" className="underline hover:text-foreground" data-testid="link-terms-from-privacy">
                Terms of Service
              </Link>
              , which are incorporated by reference.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">2. Information We Collect</h2>
            <p className="text-muted-foreground">We collect information that you provide directly to us, including:</p>
            <ul className="text-muted-foreground list-disc pl-5 space-y-1">
              <li>Client organization details (name, industry, country, contact information)</li>
              <li>Emission activity data (energy consumption, fuel usage, travel records)</li>
              <li>Financial data related to emission sources (costs, invoices)</li>
              <li>Documents and evidence you upload, including utility bills and related records</li>
              <li>Notes and calculation methodologies</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold">3. How We Use Your Information</h2>
            <p className="text-muted-foreground">Your information is used to:</p>
            <ul className="text-muted-foreground list-disc pl-5 space-y-1">
              <li>Support emissions data organization, calculations, and reporting workflows</li>
              <li>Generate reports from the data and assumptions entered into the Service</li>
              <li>Record certain data entries and modifications in the Service</li>
              <li>Provide carbon accounting consulting services</li>
              <li>Improve our platform and services</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold">4. Data Security</h2>
            <p className="text-muted-foreground">
              We use technical and organizational measures intended to protect information handled by the Service. No method of transmission or storage can be guaranteed to be completely secure.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">5. Data Retention</h2>
            <p className="text-muted-foreground">
              We retain information for as long as needed to provide the Service and for other legitimate operational, security, or legal purposes. Retention periods may vary by data type and account status. We do not promise a universal retention period; users should export information they need to keep.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">6. Data Sharing and Disclosure</h2>
            <p className="text-muted-foreground">
              We do not sell your personal information. Information may be handled by service providers that help operate the Service, including providers supporting AI-enabled features, and may be disclosed when required by law or to protect rights and safety. You control any sharing of your information with other workspace members through your use of the Service.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">7. Your Rights</h2>
            <p className="text-muted-foreground">You have the right to:</p>
            <ul className="text-muted-foreground list-disc pl-5 space-y-1">
              <li>Access your personal and emission data</li>
              <li>Request correction of inaccurate data</li>
              <li>Request deletion of your data (subject to regulatory retention requirements)</li>
              <li>Export your data in standard formats</li>
              <li>Object to the processing of your data</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold">8. Standards and methodologies</h2>
            <p className="text-muted-foreground">
              The Service includes tools and references that may support workflows informed by published greenhouse-gas accounting standards. Available methods, factors, and outputs may not fit every organization or reporting purpose. You are responsible for reviewing selections, boundaries, assumptions, and results for your use case.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">9. AI-enabled features</h2>
            <p className="text-muted-foreground">
              If you use AI-enabled features, such as bill-reading tools or the in-product assistant, the text or documents you provide may be processed by an AI service provider to deliver that feature. Do not submit information you are not authorized to share or that you do not want processed for this purpose. AI-generated results can be incomplete or inaccurate and should be reviewed before use.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">10. Data Sources & Third-Party Licensing</h2>
            <p className="text-muted-foreground">
              Our emission factor database incorporates data from several authoritative sources, each subject to its own licensing terms:
            </p>
            <ul className="text-muted-foreground list-disc pl-5 space-y-2 mt-2">
              <li>
                <span className="font-medium">Open CEDA 2025 (Comprehensive Environmental Data Archive)</span> &mdash;
                Spend-based emission factors licensed under the{" "}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer" className="underline">
                  Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
                </a>{" "}
                license. We have adapted this data by converting factors from the original denomination (kgCO2e per 1,000 JPY) to kgCO2e per USD
                using 2024 exchange rates, and by selecting a subset of 120 key industry sectors across 15 countries from the full dataset.
                In accordance with the ShareAlike provision, any redistribution of our derived Open CEDA data is offered under the same CC BY-SA 4.0 license.
              </li>
              <li>
                <span className="font-medium">DEFRA 2025 UK Government GHG Conversion Factors</span> &mdash;
                Published by the UK Department for Energy Security and Net Zero under the{" "}
                <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener noreferrer" className="underline">
                  Open Government Licence v3.0
                </a>.
              </li>
              <li>
                <span className="font-medium">IPCC, EPA, IEA, and other national government sources</span> &mdash;
                Emission factors from the Intergovernmental Panel on Climate Change Assessment Reports, the US Environmental Protection Agency
                Emission Factors Hub, the International Energy Agency, and various national government environmental agencies. These are
                used in accordance with their respective public data policies.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold">11. Analytics & Usage Data</h2>
            <p className="text-muted-foreground">
              We use <strong>PostHog</strong> (posthog.com) for product analytics to understand how users interact with the platform.
            </p>
            <p className="text-muted-foreground mt-2">What we collect:</p>
            <ul className="text-muted-foreground list-disc pl-5 space-y-1 mt-1">
              <li>Page views and navigation paths</li>
              <li>Key feature usage events (e.g. report generated, data imported, entry created)</li>
              <li>A one-way hashed user identifier — your account ID is hashed with SHA-256 before being sent, so it cannot be reversed to identify you personally</li>
              <li>User type (consultant or business) for usage segmentation</li>
            </ul>
            <p className="text-muted-foreground mt-2">
              Analytics events are intended to use a hashed account identifier and user type rather than account names or email addresses. Please review your analytics preference in Privacy settings.
            </p>
            <p className="text-muted-foreground mt-2">
              You can opt out of analytics processing at any time from your{" "}
              <Link
                href="/settings/privacy"
                className="underline hover:text-foreground"
                data-testid="link-privacy-settings"
              >
                Privacy settings
              </Link>
              . Your preference is stored in your browser and respected immediately.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">12. Contact Information</h2>
            <p className="text-muted-foreground">
              For questions about this Privacy Policy, data licensing, or to exercise your data rights, please contact Eddy Out Sustainability Consulting.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
