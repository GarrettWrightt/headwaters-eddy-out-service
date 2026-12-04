import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  CheckCircle2,
  Circle,
  ChevronRight,
  X,
  Building2,
  FolderKanban,
  BarChart3,
  FileBarChart,
  Sparkles,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";

export type OnboardingStatus = {
  hasClient: boolean;
  hasProject: boolean;
  hasEntry: boolean;
};

type Step = {
  id: string;
  title: string;
  description: string;
  icon: React.ElementType;
  href: string;
  cta: string;
  done: boolean;
};

interface OnboardingChecklistProps {
  status: OnboardingStatus;
  compact?: boolean;
}

export function useReportDone() {
  const { user } = useAuth();
  const reportDone = !!user?.onboardingReportDoneAt;

  const mutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/onboarding/report-done"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] }),
  });

  return { reportDone, markReportDone: () => mutation.mutate() };
}

export function useOnboardingDismissed() {
  const { user } = useAuth();
  const dismissed = !!user?.onboardingDismissedAt;

  const mutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/onboarding/dismiss"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] }),
  });

  return { dismissed, dismiss: () => mutation.mutate() };
}

function buildSteps(
  status: OnboardingStatus,
  reportDone: boolean,
  opts: { isBusiness: boolean; companyHref: string },
): Step[] {
  const firstStep: Step = opts.isBusiness
    ? {
        id: "client",
        title: "Your company profile",
        description: "Your company is set up as the subject of your GHG inventory.",
        icon: Building2,
        href: opts.companyHref,
        cta: "View company",
        done: status.hasClient,
      }
    : {
        id: "client",
        title: "Add your first client",
        description: "Create a client record to organise all their GHG inventory data.",
        icon: Building2,
        href: "/clients",
        cta: "Go to Clients",
        done: status.hasClient,
      };

  return [
    firstStep,
    {
      id: "project",
      title: "Create a project",
      description: opts.isBusiness
        ? "A project is one reporting period, like this year's carbon footprint."
        : "A project represents a single GHG inventory reporting period.",
      icon: FolderKanban,
      href: "/projects",
      cta: "Go to Projects",
      done: status.hasProject,
    },
    {
      id: "entry",
      title: opts.isBusiness ? "Add your emissions data" : "Add emission entries",
      description: opts.isBusiness
        ? "Log your activity across Scopes 1, 2, and 3. Guided Setup walks you through it."
        : "Log activity data and apply emission factors across Scopes 1, 2, and 3.",
      icon: BarChart3,
      href: "/projects",
      cta: "Open a Project",
      done: status.hasEntry,
    },
    {
      id: "report",
      title: "Generate your first report",
      description: opts.isBusiness
        ? "Download a GHG Protocol report to share or submit."
        : "Download a GHG Protocol–compliant CSV or DOCX report from a project.",
      icon: FileBarChart,
      href: "/projects",
      cta: "Open a Project",
      done: reportDone,
    },
  ];
}

export function OnboardingChecklist({ status, compact = false }: OnboardingChecklistProps) {
  const { user } = useAuth();
  const { dismissed, dismiss } = useOnboardingDismissed();
  const { reportDone } = useReportDone();

  const isBusiness = user?.userType === "business";
  const companyHref = user?.companyClientId ? `/clients/${user.companyClientId}` : "/clients";
  const steps = buildSteps(status, reportDone, { isBusiness, companyHref });
  const completedCount = steps.filter((s) => s.done).length;
  const allDone = completedCount === steps.length;
  const pct = (completedCount / steps.length) * 100;

  if (dismissed) return null;

  if (compact) {
    return (
      <Card
        className="border-primary/20 bg-primary/[0.03] dark:bg-primary/[0.05]"
        data-testid="card-onboarding-checklist"
      >
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Sparkles className="h-4 w-4 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold" data-testid="text-onboarding-title">
                  {allDone ? "Setup complete!" : "Getting started"}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {completedCount} of {steps.length} steps complete
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="w-24 hidden sm:block">
                <Progress value={pct} className="h-1.5" data-testid="progress-onboarding" />
              </div>
              {allDone && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground"
                  onClick={dismiss}
                  data-testid="button-dismiss-onboarding"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-1.5">
            {steps.map((step, idx) => {
              const isNext = !step.done && steps.slice(0, idx).every((s) => s.done);
              return (
                <div
                  key={step.id}
                  className="flex items-center gap-2"
                  data-testid={`onboarding-step-${step.id}`}
                >
                  {step.done ? (
                    <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                  ) : (
                    <Circle className={`h-4 w-4 shrink-0 ${isNext ? "text-primary" : "text-muted-foreground/30"}`} />
                  )}
                  <span className={`text-xs ${step.done ? "line-through text-muted-foreground" : isNext ? "font-medium" : "text-muted-foreground"}`}>
                    {step.title}
                  </span>
                  {isNext && (
                    <Link href={step.href}>
                      <Button size="sm" variant="outline" className="h-6 text-[11px] px-2 ml-auto gap-0.5" data-testid={`button-onboarding-cta-${step.id}`}>
                        {step.cta} <ChevronRight className="h-3 w-3" />
                      </Button>
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card
      className="border-primary/20 bg-primary/[0.03] dark:bg-primary/[0.05]"
      data-testid="card-onboarding-checklist"
    >
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold" data-testid="text-onboarding-title">
                {allDone ? "Setup complete — you're all set!" : "Get started with Headwaters"}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {allDone
                  ? "You've completed all onboarding steps."
                  : `${completedCount} of ${steps.length} steps complete`}
              </p>
            </div>
          </div>
          {allDone && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground"
              onClick={dismiss}
              data-testid="button-dismiss-onboarding"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <Progress
          value={pct}
          className="h-1.5 mt-3"
          data-testid="progress-onboarding"
        />
      </CardHeader>

      <CardContent className="pt-0 pb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {steps.map((step, idx) => {
            const isNext = !step.done && steps.slice(0, idx).every((s) => s.done);
            const isBlocked =
              (step.id === "project" && !status.hasClient) ||
              (step.id === "entry" && !status.hasProject) ||
              (step.id === "report" && !status.hasEntry);
            return (
              <div
                key={step.id}
                className={`relative flex flex-col gap-2 p-3 rounded-lg border transition-colors ${
                  step.done
                    ? "bg-background/60 border-border/50 opacity-70"
                    : isNext
                    ? "bg-background border-primary/30 shadow-sm"
                    : "bg-background/40 border-border/30"
                }`}
                data-testid={`onboarding-step-${step.id}`}
              >
                <div className="flex items-center gap-2">
                  {step.done ? (
                    <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />
                  ) : (
                    <Circle
                      className={`h-5 w-5 shrink-0 ${isNext ? "text-primary" : "text-muted-foreground/40"}`}
                    />
                  )}
                  <span className={`text-sm font-medium ${step.done ? "line-through text-muted-foreground" : ""}`}>
                    {step.title}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                  {step.description}
                </p>
                {!step.done && (
                  <div className="pl-7 mt-auto pt-1">
                    {isBlocked ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1 w-full"
                        disabled
                        data-testid={`button-onboarding-cta-${step.id}`}
                      >
                        {step.cta} <ChevronRight className="h-3 w-3" />
                      </Button>
                    ) : (
                      <Link href={step.href}>
                        <Button
                          size="sm"
                          variant={isNext ? "default" : "outline"}
                          className="h-7 text-xs gap-1 w-full"
                          data-testid={`button-onboarding-cta-${step.id}`}
                        >
                          {step.cta} <ChevronRight className="h-3 w-3" />
                        </Button>
                      </Link>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
