import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Droplets, Lock, Zap } from "lucide-react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { useAppConfig } from "@/hooks/use-app-config";

interface SubscriptionData {
  planTier: string;
  subscriptionStatus: string;
  betaAccess?: boolean;
}

const ACTIVE_STATUSES = new Set(["active", "trialing"]);
const EXEMPT_PATHS = ["/settings/billing", "/settings/profile", "/settings/team"];

export function PaywallGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { config, isLoading: configLoading, isError: configError, refetch: refetchConfig } = useAppConfig();
  const [location] = useLocation();

  const { data: subData, isLoading, isError } = useQuery<SubscriptionData>({
    queryKey: ["/api/billing/subscription"],
    enabled: !!user,
    staleTime: 60_000,
    retry: 2,
  });

  const isExempt = EXEMPT_PATHS.some((p) => location.startsWith(p));

  if (configLoading) {
    return (
      <div className="p-8 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
    );
  }

  if (configError && subData?.betaAccess !== true) {
    return <section className="p-8 space-y-4" role="alert">
      <h1 className="text-2xl font-semibold">Unable to load access settings</h1>
      <p>Please retry before entering your workspace.</p>
      <Button onClick={() => void refetchConfig()}>Try again</Button>
    </section>;
  }

  if ((config.betaMode || subData?.betaAccess === true) &&
      config.registrationRestricted && user && !user.emailVerified) {
    return (
      <section className="mx-auto max-w-xl p-8 space-y-4" data-testid="beta-verify-email-gate">
        <h1 className="text-2xl font-semibold">Verify your email to enter the beta</h1>
        <p className="text-muted-foreground">Open the confirmation link sent to your approved email address. Use “Resend email” above if you need another link, then reload this page.</p>
        <Button onClick={() => window.location.reload()}>I’ve verified my email</Button>
      </section>
    );
  }
  if (config.betaMode || subData?.betaAccess === true) return <>{children}</>;

  if (isExempt) {
    return <>{children}</>;
  }

  if (isLoading) {
    return (
      <div className="p-8 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
    );
  }

  const status = subData?.subscriptionStatus ?? "inactive";
  const isActive = ACTIVE_STATUSES.has(status);

  if (isActive && !isError) {
    return <>{children}</>;
  }

  const isPastDue = status === "past_due";
  const isUnpaid = status === "unpaid";

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4" data-testid="paywall-gate">
      <div className="max-w-md w-full text-center">
        <div className="flex justify-center mb-6">
          <div className="relative">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
              <Droplets className="h-8 w-8 text-primary" />
            </div>
            <div className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-muted border border-border">
              <Lock className="h-3 w-3 text-muted-foreground" />
            </div>
          </div>
        </div>

        <h1 className="text-2xl font-bold tracking-tight mb-2">
          {isError
            ? "Subscription check failed"
            : isPastDue
            ? "Payment overdue"
            : isUnpaid
            ? "Account suspended"
            : "Start your free trial"}
        </h1>
        <p className="text-muted-foreground mb-8">
          {isError
            ? "We couldn't verify your subscription. Please check your billing settings or try again."
            : isPastDue
            ? "A recent payment failed. Please update your payment method to restore access."
            : isUnpaid
            ? "Your account has been suspended due to unpaid invoices. Update your payment method to resume."
            : "Choose a plan to start your 7-day free trial. Your card won't be charged until day 8 — cancel any time before then."}
        </p>

        <div className="space-y-3">
          {!isError && !isPastDue && !isUnpaid && (
            <Button asChild className="w-full" size="lg" data-testid="button-paywall-subscribe">
              <Link href="/pricing">
                <Zap className="h-4 w-4 mr-2" />
                Start 7-day free trial
              </Link>
            </Button>
          )}

          <Button asChild variant={isError || isPastDue || isUnpaid ? "default" : "outline"} className="w-full" size={isError || isPastDue || isUnpaid ? "lg" : "default"} data-testid="button-paywall-billing">
            <Link href="/settings/billing">
              {isPastDue || isUnpaid ? "Update payment method" : "Manage billing"}
            </Link>
          </Button>
        </div>

        <p className="mt-6 text-sm text-muted-foreground">
          Questions?{" "}
          <a
            href="/help"
            className="underline underline-offset-2 hover:text-foreground"
          >
            Visit our Help Center
          </a>
        </p>
      </div>
    </div>
  );
}
