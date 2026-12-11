import { Link } from "wouter";
import { ArrowRight, CheckCircle2, Compass, ClipboardCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useInventorySetup } from "@/hooks/use-inventory-setup";
import { nextStep } from "@/lib/inventory-workflow";
import type { Project } from "@shared/schema";

const toneIcon = {
  do: Compass,
  review: ClipboardCheck,
  done: CheckCircle2,
};

/**
 * One obvious next action for an inventory, shared by the project page, the
 * project dashboard and the report so they never disagree about what to do
 * next. It derives the step from the same setup model as the stepper.
 */
export function NextStepBanner({ project, className }: { project: Project; className?: string }) {
  const { steps } = useInventorySetup(project);
  const step = nextStep(project, steps);
  const Icon = toneIcon[step.tone];
  return (
    <Card className={`border-primary/40 bg-primary/5 ${className ?? ""}`} data-testid="next-step-banner">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Your next step</p>
            <p className="font-medium" data-testid="next-step-title">{step.title}</p>
            {step.hint && <p className="text-xs text-muted-foreground">{step.hint}</p>}
          </div>
        </div>
        <Link href={step.href} className="shrink-0">
          <Button className="gap-1" data-testid="button-next-step-cta">{step.cta} <ArrowRight className="h-4 w-4" /></Button>
        </Link>
      </CardContent>
    </Card>
  );
}
