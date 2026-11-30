import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Cookie } from "lucide-react";
import {
  getAnalyticsConsent,
  setAnalyticsConsent,
  subscribeToAnalyticsConsent,
  type AnalyticsConsent,
} from "@/lib/analytics";

export function AnalyticsConsentBanner() {
  const [consent, setConsent] = useState<AnalyticsConsent>("accepted");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setConsent(getAnalyticsConsent());
    setMounted(true);
    return subscribeToAnalyticsConsent(() => {
      setConsent(getAnalyticsConsent());
    });
  }, []);

  if (!mounted || consent !== "unknown") return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Analytics consent"
      data-testid="banner-analytics-consent"
      className="fixed inset-x-4 bottom-4 z-[100] mx-auto max-w-2xl rounded-lg border bg-background p-4 shadow-lg sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-100 dark:bg-violet-900/30">
          <Cookie className="h-4 w-4 text-violet-700 dark:text-violet-400" />
        </div>
        <div className="flex-1 space-y-1">
          <p className="text-sm font-medium" data-testid="text-consent-banner-title">
            We value your privacy
          </p>
          <p className="text-sm text-muted-foreground">
            We'd like to collect anonymous usage data to improve Headwaters. No personal details
            or client emission data is ever sent. You can change this anytime in{" "}
            <Link
              href="/settings/privacy"
              className="underline hover:text-foreground"
              data-testid="link-consent-banner-manage"
            >
              Privacy settings
            </Link>
            .
          </p>
        </div>
        <div className="flex shrink-0 flex-row gap-2 sm:flex-col sm:items-stretch">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAnalyticsConsent("rejected")}
            data-testid="button-analytics-reject"
          >
            Reject
          </Button>
          <Button
            size="sm"
            onClick={() => setAnalyticsConsent("accepted")}
            data-testid="button-analytics-accept"
          >
            Accept analytics
          </Button>
        </div>
      </div>
    </div>
  );
}
