import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { PLAN_TIERS, PLAN_NAMES, type PlanTier } from "@shared/plan-tiers";
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Zap,
  Users,
  FlaskConical,
  ImageIcon,
  TriangleAlert,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "wouter";
import { useEffect } from "react";

interface StripeSubscriptionDetails {
  id: string;
  status: string;
  current_period_end: number | null;
  cancel_at_period_end: boolean | null;
}

interface SubscriptionData {
  planTier: string;
  subscriptionStatus: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscription: StripeSubscriptionDetails | null;
  usage: {
    seatCount: number;
    customFactorCount: number;
    hasLogo: boolean;
  } | null;
  limits: {
    maxTeamSeats: number | null;
    maxCustomFactors: number | null;
    allowBranding: boolean;
  } | null;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "active") {
    return (
      <Badge className="gap-1 bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800">
        <CheckCircle2 className="h-3 w-3" />
        Active
      </Badge>
    );
  }
  if (status === "trialing") {
    return (
      <Badge className="gap-1 bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200 dark:border-blue-800">
        <Zap className="h-3 w-3" />
        Trial
      </Badge>
    );
  }
  if (status === "past_due") {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertCircle className="h-3 w-3" />
        Past Due
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="gap-1">
      <AlertCircle className="h-3 w-3" />
      {status === "inactive" ? "No subscription" : status}
    </Badge>
  );
}

function BrandingUsageRow({
  icon,
  label,
  allowed,
  hasLogo,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  allowed: boolean;
  hasLogo: boolean;
  testId?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2" data-testid={testId}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
        {icon}
        <span>{label}</span>
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0">
        {!allowed ? (
          <>
            <span className="text-sm text-muted-foreground">Not available on this plan</span>
            <Link href="/pricing" className="text-xs underline underline-offset-2 hover:opacity-80 text-amber-600 dark:text-amber-400">
              Upgrade to unlock
            </Link>
          </>
        ) : hasLogo ? (
          <span className="text-sm font-medium text-green-700 dark:text-green-400">Logo uploaded</span>
        ) : (
          <span className="text-sm text-muted-foreground">No logo uploaded yet</span>
        )}
      </div>
    </div>
  );
}

function UsageRow({
  icon,
  label,
  used,
  max,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  used: number;
  max: number | null;
  testId?: string;
}) {
  // null means unlimited (Infinity is not JSON-serializable)
  const isUnlimited = max === null;
  // Guard against max===0 (free tier with 0 cap) to avoid divide-by-zero NaN
  const pct = isUnlimited
    ? 0
    : max === 0
      ? 100
      : Math.min(100, Math.round((used / max) * 100));
  const isNearLimit = !isUnlimited && pct >= 80;
  const isAtLimit = !isUnlimited && (max === 0 || used >= max);

  return (
    <div className="space-y-1.5 py-2" data-testid={testId}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
          {icon}
          <span>{label}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isNearLimit && (
            <TriangleAlert
              className={`h-3.5 w-3.5 ${isAtLimit ? "text-destructive" : "text-amber-500"}`}
              data-testid={`${testId}-warning-icon`}
            />
          )}
          <span
            className={`text-sm font-medium tabular-nums ${isAtLimit ? "text-destructive" : isNearLimit ? "text-amber-600 dark:text-amber-400" : ""}`}
          >
            {isUnlimited ? (
              <span className="text-muted-foreground">Unlimited</span>
            ) : (
              `${used} / ${max}`
            )}
          </span>
        </div>
      </div>
      {!isUnlimited && (
        <div
          className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
          data-testid={`${testId}-progress`}
        >
          <div
            className={`h-full rounded-full transition-all ${isAtLimit ? "bg-destructive" : isNearLimit ? "bg-amber-500" : "bg-primary"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {isNearLimit && (
        <p className={`text-xs ${isAtLimit ? "text-destructive" : "text-amber-600 dark:text-amber-400"}`}>
          {isAtLimit ? "Limit reached." : `${pct}% used.`}{" "}
          <Link href="/pricing" className="underline underline-offset-2 hover:opacity-80">
            Upgrade your plan
          </Link>{" "}
          to increase this limit.
        </p>
      )}
    </div>
  );
}

export default function Billing() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location] = useLocation();

  useEffect(() => {
    if (location.includes("success=1")) {
      toast({ title: "Subscription activated!", description: "Thank you for subscribing to Headwaters." });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
    }
  }, [location]);

  const { data: subData, isLoading } = useQuery<SubscriptionData>({
    queryKey: ["/api/billing/subscription"],
    enabled: !!user,
  });

  const portalMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/billing/create-portal-session", {});
      return await res.json();
    },
    onSuccess: (data) => {
      if (data.url) {
        window.location.href = data.url;
      }
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const isAdmin = user?.role === "admin";
  const isActive = subData?.subscriptionStatus === "active" || subData?.subscriptionStatus === "trialing";
  const hasStripeCustomer = !!subData?.stripeCustomerId;

  const currentPeriodEnd = subData?.subscription?.current_period_end;
  const renewalDate = currentPeriodEnd
    ? new Date(currentPeriodEnd * 1000).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;

  const cancelAtPeriodEnd = subData?.subscription?.cancel_at_period_end;

  const usage = subData?.usage;
  const limits = subData?.limits;

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Billing & Subscription</h1>
        <p className="text-muted-foreground mt-1">
          Manage your subscription and payment details.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Current plan */}
          <Card data-testid="card-billing-plan">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <CreditCard className="h-4 w-4" />
                Current Plan
              </CardTitle>
              <CardDescription>Your organization's subscription details</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium capitalize">
                    {subData?.planTier && subData.planTier !== PLAN_TIERS.FREE
                      ? (PLAN_NAMES[subData.planTier as PlanTier] ?? subData.planTier)
                      : "Free / No Plan"}
                  </p>
                  {renewalDate && !cancelAtPeriodEnd && (
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Renews on {renewalDate}
                    </p>
                  )}
                  {renewalDate && cancelAtPeriodEnd && (
                    <p className="text-sm text-amber-600 dark:text-amber-400 mt-0.5">
                      Cancels on {renewalDate}
                    </p>
                  )}
                </div>
                <StatusBadge status={subData?.subscriptionStatus ?? "inactive"} />
              </div>

              {isActive && subData?.subscription && (
                <>
                  <Separator />
                  <div className="text-sm text-muted-foreground space-y-1">
                    <p>
                      Subscription ID:{" "}
                      <span className="font-mono text-xs">{subData.stripeSubscriptionId}</span>
                    </p>
                  </div>
                </>
              )}

              {!isActive && (
                <>
                  <Separator />
                  <div className="rounded-lg bg-muted/50 p-4">
                    <p className="text-sm text-muted-foreground mb-3">
                      Subscribe to unlock full access to Headwaters for your organization.
                    </p>
                    <Button asChild size="sm" data-testid="button-view-plans">
                      <Link href="/pricing">View pricing plans</Link>
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Plan usage */}
          {usage && limits && (
            <Card data-testid="card-billing-usage">
              <CardHeader>
                <CardTitle className="text-base">Plan Usage</CardTitle>
                <CardDescription>How your organization is using its current plan limits</CardDescription>
              </CardHeader>
              <CardContent className="divide-y divide-border">
                <UsageRow
                  icon={<Users className="h-4 w-4 shrink-0" />}
                  label="Team seats"
                  used={usage.seatCount}
                  max={limits.maxTeamSeats}
                  testId="usage-row-seats"
                />
                <UsageRow
                  icon={<FlaskConical className="h-4 w-4 shrink-0" />}
                  label="Custom emission factors"
                  used={usage.customFactorCount}
                  max={limits.maxCustomFactors}
                  testId="usage-row-factors"
                />
                <BrandingUsageRow
                  icon={<ImageIcon className="h-4 w-4 shrink-0" />}
                  label="Report branding & logo"
                  allowed={limits.allowBranding}
                  hasLogo={usage.hasLogo}
                  testId="usage-row-branding"
                />
              </CardContent>
            </Card>
          )}

          {/* Manage subscription */}
          {hasStripeCustomer && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Manage Subscription</CardTitle>
                <CardDescription>
                  {isActive
                    ? "Update your payment method, download invoices, or cancel your subscription."
                    : "Update your payment method to restore access to your subscription."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {isAdmin ? (
                  <Button
                    variant="outline"
                    disabled={portalMutation.isPending}
                    onClick={() => portalMutation.mutate()}
                    data-testid="button-open-portal"
                  >
                    {portalMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                      <ExternalLink className="h-4 w-4 mr-2" />
                    )}
                    Open Billing Portal
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Only admins can manage the subscription. Contact your organization admin.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Need help */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Need help?</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Questions about your subscription?{" "}
                <a
                  href="/help"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Visit our Help Center
                </a>
                .
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
