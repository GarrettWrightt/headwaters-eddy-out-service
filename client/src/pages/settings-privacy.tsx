import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Shield, BarChart3 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { isAnalyticsOptedOut, setAnalyticsOptOut, subscribeToAnalyticsConsent } from "@/lib/analytics";

export default function SettingsPrivacy() {
  const { toast } = useToast();
  const [optedIn, setOptedIn] = useState(false);

  useEffect(() => {
    setOptedIn(!isAnalyticsOptedOut());
    return subscribeToAnalyticsConsent(() => {
      setOptedIn(!isAnalyticsOptedOut());
    });
  }, []);

  function handleToggle(nextOptedIn: boolean) {
    setOptedIn(nextOptedIn);
    setAnalyticsOptOut(!nextOptedIn);
    toast({
      title: nextOptedIn ? "Analytics enabled" : "Analytics disabled",
      description: nextOptedIn
        ? "Thanks for helping us improve the product."
        : "We will no longer collect usage data from your browser.",
    });
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1
          className="text-2xl font-bold tracking-tight flex items-center gap-2"
          data-testid="heading-privacy-settings"
        >
          <Shield className="h-6 w-6" />
          Privacy
        </h1>
        <p className="text-muted-foreground mt-1">
          Manage how your usage data is processed by Headwaters.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Product Analytics</CardTitle>
          <CardDescription>
            We use privacy-friendly analytics (PostHog) to understand which features people use.
            We never collect your name, email, or any client emission data — only a hashed user ID
            and anonymous event counts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-start justify-between gap-4 py-2">
            <div className="flex gap-3">
              <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-violet-100 dark:bg-violet-900/30 shrink-0">
                <BarChart3 className="h-4 w-4 text-violet-700 dark:text-violet-400" />
              </div>
              <div>
                <Label
                  htmlFor="toggle-analytics-opt-in"
                  className="text-sm font-medium cursor-pointer"
                >
                  Help improve the product by sharing usage data
                </Label>
                <p className="text-sm text-muted-foreground mt-0.5">
                  When enabled, anonymous page views and feature usage events are sent to our
                  analytics tool. Turn this off at any time.
                </p>
              </div>
            </div>
            <Switch
              id="toggle-analytics-opt-in"
              data-testid="toggle-analytics-opt-in"
              checked={optedIn}
              onCheckedChange={handleToggle}
            />
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Your preference is stored in this browser. To learn more about what we collect, read our{" "}
        <Link
          href="/privacy"
          className="underline hover:text-foreground"
          data-testid="link-privacy-policy"
        >
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}
