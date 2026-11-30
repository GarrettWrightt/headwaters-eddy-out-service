import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check, Zap, Building2, Loader2, Droplets, Briefcase, Users2, type LucideIcon, ArrowRight } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation, useSearch } from "wouter";
import { cn } from "@/lib/utils";
import { PLAN_TIERS, PLAN_NAMES } from "@shared/plan-tiers";

interface PlanPrice {
  id: string;
  unit_amount: number | null;
  currency: string | null;
  recurring: { interval?: "month" | "year" | "week" | "day"; interval_count?: number } | null;
}

interface Plan {
  id: string;
  name: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  prices: PlanPrice[];
}

interface CheckoutResponse {
  url?: string;
}

const PLAN_FEATURES: Record<string, string[]> = {
  [PLAN_TIERS.CONFLUENCE]: [
    "Single-company workspace",
    "Unlimited emission entries & projects",
    "Full Scope 1, 2 & 3 tracking",
    "GHG Protocol & ISO 14064 reports",
    "PDF import with automatic data extraction",
    "Audit trail & data validation",
    "Up to 5 team seats",
  ],
  [PLAN_TIERS.TRIBUTARY]: [
    "Up to 5 client accounts per year",
    "Multi-client portfolio dashboard",
    "Per-client GHG reports with methodology appendix",
    "CSV & PDF import wizards",
    "Full Scope 1, 2 & 3 with market-based Scope 2",
    "Audit trail for ISO 14064-3 assurance",
    "Team collaboration",
  ],
  [PLAN_TIERS.MAINSTREAM]: [
    "Unlimited client accounts",
    `Everything in ${PLAN_NAMES[PLAN_TIERS.TRIBUTARY]}`,
    "Unlimited team seats",
    "Custom emission factors",
    "White-label report branding",
    "Priority support",
    "Advanced scenario modeling",
  ],
  default: [
    "Unlimited emission entries",
    "Multiple projects & clients",
    "GHG Protocol & ISO 14064 reports",
    "PDF import with automatic data extraction",
    "Audit trail & data validation",
    "Team collaboration",
  ],
};

const PLAN_ICONS: Record<string, LucideIcon> = {
  [PLAN_TIERS.CONFLUENCE]: Building2,
  [PLAN_TIERS.TRIBUTARY]: Briefcase,
  [PLAN_TIERS.MAINSTREAM]: Users2,
  default: Zap,
};

type BillingPeriod = "monthly" | "annual";

export default function Pricing() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const search = useSearch();
  const isWelcome = new URLSearchParams(search).get("welcome") === "1";

  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("annual");

  const { data: plansData, isLoading: plansLoading } = useQuery<{ plans: Plan[] }>({
    queryKey: ["/api/billing/plans"],
  });

  const { data: subData } = useQuery<{ planTier: string; subscriptionStatus: string }>({
    queryKey: ["/api/billing/subscription"],
    enabled: !!user,
  });

  const checkoutMutation = useMutation<CheckoutResponse, Error, string>({
    mutationFn: async (priceId: string) => {
      const res = await apiRequest("POST", "/api/billing/create-checkout-session", { priceId });
      return (await res.json()) as CheckoutResponse;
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

  const isActive =
    subData?.subscriptionStatus === "active" || subData?.subscriptionStatus === "trialing";
  const isAdmin = user?.role === "admin";

  const plans: Plan[] = plansData?.plans ?? [];
  const sortedPlans = [...plans].sort((a, b) => {
    const aMin = Math.min(...(a.prices ?? []).map((p) => p.unit_amount ?? 0));
    const bMin = Math.min(...(b.prices ?? []).map((p) => p.unit_amount ?? 0));
    return aMin - bMin;
  });

  function formatPrice(unit_amount: number, currency: string) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: 0,
    }).format(unit_amount / 100);
  }

  function getSavingsPct(monthly: PlanPrice, yearly: PlanPrice) {
    if (!monthly.unit_amount || !yearly.unit_amount) return 0;
    return Math.round((1 - yearly.unit_amount / (monthly.unit_amount * 12)) * 100);
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-4 py-16">

        {/* Welcome banner for new signups */}
        {isWelcome && (
          <div className="mb-10 rounded-2xl bg-primary/5 border border-primary/20 px-6 py-5 text-center">
            <div className="flex justify-center mb-3">
              <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center">
                <Droplets className="h-5 w-5 text-primary-foreground" />
              </div>
            </div>
            <h2 className="font-bold text-lg mb-1">One last step — choose your plan</h2>
            <p className="text-sm text-muted-foreground">
              Your account is ready. Pick a plan to start your <strong>7-day free trial</strong>. No charge today — your card won't be billed until your trial ends.
            </p>
          </div>
        )}

        <div className="text-center mb-10">
          <div className="flex justify-center mb-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary">
              <Droplets className="h-6 w-6 text-primary-foreground" />
            </div>
          </div>
          <h1 className="text-3xl font-bold tracking-tight mb-3">Simple, transparent pricing</h1>
          <p className="text-muted-foreground text-lg max-w-xl mx-auto mb-6">
            Start your 7-day free trial today. Cancel any time — no questions asked.
          </p>

          {isActive && (
            <Badge className="mb-4" variant="default">
              You have an active subscription
            </Badge>
          )}

          {/* Billing period toggle */}
          <div className="inline-flex items-center rounded-full border bg-muted p-1 gap-1" data-testid="billing-period-toggle">
            <button
              onClick={() => setBillingPeriod("monthly")}
              className={cn(
                "rounded-full px-5 py-1.5 text-sm font-medium transition-all",
                billingPeriod === "monthly"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="toggle-monthly"
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingPeriod("annual")}
              className={cn(
                "rounded-full px-5 py-1.5 text-sm font-medium transition-all flex items-center gap-2",
                billingPeriod === "annual"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="toggle-annual"
            >
              Annual
              <span className="rounded-full bg-primary/10 text-primary text-xs px-2 py-0.5 font-semibold">
                Save up to 17%
              </span>
            </button>
          </div>
        </div>

        {plansLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : sortedPlans.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <p>No plans are available at this time. Please check back soon.</p>
          </div>
        ) : (
          <div className={`grid gap-6 ${sortedPlans.length === 1 ? "max-w-sm mx-auto" : sortedPlans.length === 2 ? "md:grid-cols-2" : "lg:grid-cols-3 md:grid-cols-2"}`}>
            {sortedPlans.map((plan, idx) => {
              const planKey = plan.name.toLowerCase();
              const Icon = PLAN_ICONS[planKey] ?? (idx === 0 ? Building2 : idx === 1 ? Briefcase : Users2);
              const features = PLAN_FEATURES[planKey] ?? PLAN_FEATURES.default;
              const monthlyPrice = plan.prices?.find((p) => p.recurring?.interval === "month");
              const yearlyPrice = plan.prices?.find((p) => p.recurring?.interval === "year");
              const isPopular = idx === Math.floor(sortedPlans.length / 2);

              const activePrice = billingPeriod === "annual" ? yearlyPrice : monthlyPrice;
              const savingsPct = monthlyPrice && yearlyPrice ? getSavingsPct(monthlyPrice, yearlyPrice) : 0;

              return (
                <Card
                  key={plan.id}
                  className={`relative flex flex-col ${isPopular ? "border-primary shadow-lg" : ""}`}
                  data-testid={`card-plan-${plan.id}`}
                >
                  {isPopular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                      <Badge className="px-3 py-1">Most Popular</Badge>
                    </div>
                  )}
                  <CardHeader className="pb-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                        <Icon className="h-5 w-5 text-primary" />
                      </div>
                      <CardTitle className="text-xl">{plan.name}</CardTitle>
                    </div>
                    {plan.description && (
                      <CardDescription className="text-sm">{plan.description}</CardDescription>
                    )}

                    {/* Price display */}
                    <div className="mt-4">
                      {billingPeriod === "monthly" && monthlyPrice && monthlyPrice.unit_amount != null ? (
                        <>
                          <div className="flex items-end gap-1">
                            <span className="text-4xl font-bold">
                              {formatPrice(monthlyPrice.unit_amount, monthlyPrice.currency ?? "usd")}
                            </span>
                            <span className="text-muted-foreground mb-1">/month</span>
                          </div>
                          {yearlyPrice && yearlyPrice.unit_amount != null && savingsPct > 0 && (
                            <p className="text-sm text-muted-foreground mt-1">
                              Switch to annual and{" "}
                              <button
                                onClick={() => setBillingPeriod("annual")}
                                className="text-primary font-medium hover:underline"
                              >
                                save {savingsPct}%
                              </button>
                            </p>
                          )}
                        </>
                      ) : billingPeriod === "annual" && yearlyPrice && yearlyPrice.unit_amount != null ? (
                        <>
                          <div className="flex items-end gap-2">
                            <span className="text-4xl font-bold">
                              {monthlyPrice && monthlyPrice.unit_amount
                                ? formatPrice(Math.round(yearlyPrice.unit_amount / 12), yearlyPrice.currency ?? "usd")
                                : formatPrice(yearlyPrice.unit_amount, yearlyPrice.currency ?? "usd")}
                            </span>
                            <span className="text-muted-foreground mb-1">/month</span>
                            {savingsPct > 0 && (
                              <Badge variant="secondary" className="mb-1 text-primary bg-primary/10">
                                Save {savingsPct}%
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">
                            Billed annually as{" "}
                            <strong>{formatPrice(yearlyPrice.unit_amount, yearlyPrice.currency ?? "usd")}/year</strong>
                          </p>
                        </>
                      ) : monthlyPrice && monthlyPrice.unit_amount != null ? (
                        <div className="flex items-end gap-1">
                          <span className="text-4xl font-bold">
                            {formatPrice(monthlyPrice.unit_amount, monthlyPrice.currency ?? "usd")}
                          </span>
                          <span className="text-muted-foreground mb-1">/month</span>
                        </div>
                      ) : null}
                    </div>

                    {/* Trial callout */}
                    <div className="mt-3 rounded-lg bg-primary/5 border border-primary/10 px-3 py-2 text-xs text-primary font-medium">
                      7-day free trial · No charge today
                    </div>
                  </CardHeader>

                  <CardContent className="flex-1">
                    <ul className="space-y-2">
                      {features.map((feature) => (
                        <li key={feature} className="flex items-center gap-2 text-sm">
                          <Check className="h-4 w-4 text-primary shrink-0" />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </CardContent>

                  <CardFooter className="flex flex-col gap-2 pt-4">
                    {user ? (
                      isActive ? (
                        <Button className="w-full" variant="outline" disabled data-testid={`button-current-plan-${plan.id}`}>
                          Current Plan
                        </Button>
                      ) : isAdmin ? (
                        <>
                          {activePrice && activePrice.unit_amount != null && (
                            <Button
                              className="w-full gap-2"
                              variant={isPopular ? "default" : "outline"}
                              disabled={checkoutMutation.isPending}
                              onClick={() => checkoutMutation.mutate(activePrice.id)}
                              data-testid={`button-subscribe-${billingPeriod}-${plan.id}`}
                            >
                              {checkoutMutation.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <ArrowRight className="h-4 w-4" />
                              )}
                              Start 7-day free trial
                            </Button>
                          )}
                          {!activePrice && monthlyPrice && monthlyPrice.unit_amount != null && (
                            <Button
                              className="w-full gap-2"
                              variant={isPopular ? "default" : "outline"}
                              disabled={checkoutMutation.isPending}
                              onClick={() => checkoutMutation.mutate(monthlyPrice.id)}
                              data-testid={`button-subscribe-monthly-${plan.id}`}
                            >
                              {checkoutMutation.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <ArrowRight className="h-4 w-4" />
                              )}
                              Start 7-day free trial
                            </Button>
                          )}
                        </>
                      ) : (
                        <p
                          className="text-sm text-muted-foreground text-center w-full"
                          data-testid={`text-admin-only-${plan.id}`}
                        >
                          Only admins can purchase a subscription. Contact your organization admin.
                        </p>
                      )
                    ) : (
                      <Button className="w-full gap-2" asChild>
                        <Link href="/register" data-testid="link-get-started">
                          <ArrowRight className="h-4 w-4" />
                          Start 7-day free trial
                        </Link>
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}

        <div className="mt-12 text-center space-y-3">
          <p className="text-sm text-muted-foreground font-medium">
            All plans include a 7-day free trial. Your card is saved securely via Stripe but not charged until day 8.
          </p>
          <p className="text-xs text-muted-foreground">
            By starting a trial you agree to our{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-foreground" data-testid="link-terms-pricing">
              Terms of Service
            </Link>
            . Subscriptions auto-renew; cancel any time before day 8 to avoid charges.
          </p>
          <p className="text-sm text-muted-foreground">
            Questions about plans or billing?{" "}
            <a href="/help" className="underline underline-offset-2 hover:text-foreground">
              Visit our Help Center
            </a>
            .
          </p>
          {user && (
            <Button variant="ghost" asChild className="mt-2">
              <Link href="/settings/billing">Manage your subscription</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
