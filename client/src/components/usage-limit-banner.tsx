import { X, AlertTriangle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "wouter";
import { useState, useEffect } from "react";
import { useAppConfig } from "@/hooks/use-app-config";

interface SubscriptionData {
  planTier: string;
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

interface LimitWarning {
  key: string;
  message: string;
  isAtLimit: boolean;
}

function computeWarnings(data: SubscriptionData): LimitWarning[] {
  const warnings: LimitWarning[] = [];
  const { usage, limits } = data;

  if (!usage || !limits) return warnings;

  function check(
    key: string,
    used: number,
    max: number | null,
    label: string,
    unit: string
  ) {
    if (max === null) return;
    const pct = max === 0 ? 100 : Math.min(100, Math.round((used / max) * 100));
    const atLimit = used >= max || max === 0;
    const nearLimit = pct >= 80;
    if (!nearLimit) return;
    warnings.push({
      key,
      message: `You're using ${used} of your ${max} ${label} ${unit}`,
      isAtLimit: atLimit,
    });
  }

  check("seats", usage.seatCount, limits.maxTeamSeats, "team", "seats");
  check(
    "factors",
    usage.customFactorCount,
    limits.maxCustomFactors,
    "custom emission",
    "factors"
  );

  return warnings;
}

const SESSION_KEY_PREFIX = "headwaters.usageBanner.dismissed.";

export function UsageLimitBanner() {
  const { user } = useAuth();
  const { config, isLoading: configLoading } = useAppConfig();
  const [location] = useLocation();
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => {
    try {
      const stored = sessionStorage.getItem(`${SESSION_KEY_PREFIX}keys`);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  const { data } = useQuery<SubscriptionData>({
    queryKey: ["/api/billing/subscription"],
    enabled: !!user,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (dismissedKeys.size > 0) {
      sessionStorage.setItem(
        `${SESSION_KEY_PREFIX}keys`,
        JSON.stringify(Array.from(dismissedKeys))
      );
    }
  }, [dismissedKeys]);

  if (!user || !data || config.betaMode || configLoading) return null;

  if (location.startsWith("/settings/billing")) return null;

  const warnings = computeWarnings(data).filter(
    (w) => !dismissedKeys.has(w.key)
  );

  if (warnings.length === 0) return null;

  const top = warnings[0];

  function dismiss() {
    setDismissedKeys((prev) => new Set(Array.from(prev).concat(top.key)));
  }

  const bgClass = top.isAtLimit
    ? "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"
    : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800";

  const iconClass = top.isAtLimit
    ? "text-red-600 dark:text-red-400"
    : "text-amber-600 dark:text-amber-400";

  const textClass = top.isAtLimit
    ? "text-red-800 dark:text-red-200"
    : "text-amber-800 dark:text-amber-200";

  const linkClass = top.isAtLimit
    ? "text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-100 underline underline-offset-2"
    : "text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100 underline underline-offset-2";

  const dismissClass = top.isAtLimit
    ? "text-red-600 dark:text-red-400 hover:text-red-900 dark:hover:text-red-100 transition-colors ml-1"
    : "text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-100 transition-colors ml-1";

  return (
    <div
      className={`flex items-center justify-between gap-3 border-b px-4 py-2.5 text-sm ${bgClass}`}
      data-testid="banner-usage-limit"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className={`h-4 w-4 shrink-0 ${iconClass}`} />
        <span className={`truncate ${textClass}`}>{top.message}.</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/settings/billing"
          className={`font-medium transition-colors ${linkClass}`}
          data-testid="link-usage-limit-billing"
        >
          Manage plan
        </Link>
        <button
          onClick={dismiss}
          className={dismissClass}
          data-testid="button-dismiss-usage-banner"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
