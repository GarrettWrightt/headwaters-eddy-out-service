import { useLocation } from "wouter";
import { useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Building2,
  FolderKanban,
  BarChart3,
  FileBarChart,
  Droplets,
  ArrowRight,
} from "lucide-react";

const consultantSteps = [
  {
    icon: Building2,
    title: "Add your first client",
    description: "Create a client record to organise their GHG inventory data.",
  },
  {
    icon: FolderKanban,
    title: "Create a project",
    description: "A project represents a single GHG inventory reporting period.",
  },
  {
    icon: BarChart3,
    title: "Add emission entries",
    description: "Log activity data across Scopes 1, 2, and 3 with emission factors.",
  },
  {
    icon: FileBarChart,
    title: "Generate your first report",
    description: "Download a GHG Protocol–compliant CSV or DOCX report.",
  },
];

const businessSteps = [
  {
    icon: Building2,
    title: "Your company is set up",
    description: "We've created your company profile. Add details any time under My Company.",
  },
  {
    icon: FolderKanban,
    title: "Create a project",
    description: "A project is one reporting period, like this year's carbon footprint.",
  },
  {
    icon: BarChart3,
    title: "Add your emissions data",
    description: "Log your activity across Scopes 1, 2, and 3. Guided Setup walks you through it.",
  },
  {
    icon: FileBarChart,
    title: "Generate your first report",
    description: "Download a GHG Protocol report to share or submit.",
  },
];

export function WelcomeModal() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  const dismissMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/dismiss-welcome"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    },
  });

  if (!user || user.hasSeenWelcome) return null;

  const isBusiness = user.userType === "business";
  const steps = isBusiness ? businessSteps : consultantSteps;

  const handleGetStarted = async () => {
    await dismissMutation.mutateAsync();
    setLocation(isBusiness ? "/projects" : "/clients");
  };

  const handleOpenChange = async (open: boolean) => {
    if (!open && !dismissMutation.isPending) {
      await dismissMutation.mutateAsync();
    }
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="dialog-welcome">
        <DialogHeader>
          <div className="mx-auto mb-3 h-12 w-12 rounded-xl bg-primary flex items-center justify-center">
            <Droplets className="h-6 w-6 text-primary-foreground" />
          </div>
          <DialogTitle className="text-center text-xl" data-testid="text-welcome-title">
            Welcome to Headwaters
          </DialogTitle>
          <DialogDescription className="text-center" data-testid="text-welcome-description">
            {isBusiness
              ? "Headwaters helps you track and report your company's greenhouse gas emissions with confidence. Here's how to build your first GHG inventory in four quick steps."
              : "Headwaters helps sustainability consultants and businesses track and report greenhouse gas emissions with confidence. Here's how to set up your first GHG inventory in four quick steps."}
          </DialogDescription>
        </DialogHeader>

        <ol className="my-2 space-y-3">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <li
                key={step.title}
                className="flex items-start gap-3"
                data-testid={`welcome-step-${idx + 1}`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-sm font-semibold">
                  {idx + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                    <p className="text-sm font-medium">{step.title}</p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {step.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        <DialogFooter>
          <Button
            className="w-full sm:w-auto gap-2"
            onClick={handleGetStarted}
            disabled={dismissMutation.isPending}
            data-testid="button-welcome-get-started"
          >
            Get Started
            <ArrowRight className="h-4 w-4" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
