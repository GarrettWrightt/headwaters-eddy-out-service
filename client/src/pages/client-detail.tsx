import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { PortalAccessCard } from "@/components/portal-access-card";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  Plus,
  FolderKanban,
  Mail,
  User,
  Globe,
  TrendingUp,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useState } from "react";
import { ProjectTypeSelector, ProjectTypeBadge } from "@/components/project-type-selector";
import { portfolioTotals, type PortfolioRow } from "@shared/portfolio";
import type { Client, Project } from "@shared/schema";

const tt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 1 });

const signoffBadge: Record<string, { label: string; variant: "default" | "secondary" | "outline" }> = {
  approved: { label: "Signed off", variant: "default" },
  submitted: { label: "In review", variant: "secondary" },
  draft: { label: "Draft", variant: "outline" },
};

export default function ClientDetail() {
  const { canWrite } = useAuth();
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [selectedProjectType, setSelectedProjectType] = useState("");

  const { data: client, isLoading: loadingClient } = useQuery<Client>({
    queryKey: ["/api/clients", id],
  });

  const { data: projects, isLoading: loadingProjects } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });

  const { data: portfolio } = useQuery<{ rows: PortfolioRow[] }>({
    queryKey: ["/api/portfolio"],
  });

  const clientProjects = projects?.filter((p) => p.clientId === id) || [];
  const clientRows = portfolio?.rows.filter((r) => r.clientId === id) ?? [];
  const rowByProject = new Map(clientRows.map((r) => [r.projectId, r]));
  const roll = portfolioTotals(clientRows);
  const scope1 = clientRows.reduce((s, r) => s + r.scope1T, 0);
  const scope2 = clientRows.reduce((s, r) => s + r.scope2MarketT, 0);
  const scope3 = clientRows.reduce((s, r) => s + r.scope3T, 0);
  const rollTotal = roll.totalMarketT;
  const pct = (n: number) => (rollTotal > 0 ? Math.round((n / rollTotal) * 100) : 0);
  const hasData = clientRows.some((r) => r.entryCount > 0);

  const createProjectMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await apiRequest("POST", "/api/projects", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      setProjectDialogOpen(false);
      setSelectedProjectType("");
      toast({ title: "Project created" });
      import("@/lib/analytics").then(({ trackEvent }) => trackEvent("project_created"));
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const handleCreateProject = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createProjectMutation.mutate({
      clientId: id,
      name: fd.get("name") as string,
      reportingPeriodStart: fd.get("periodStart") as string,
      reportingPeriodEnd: fd.get("periodEnd") as string,
      baselineYear: fd.get("baselineYear") as string || undefined,
      notes: fd.get("notes") as string || undefined,
      projectType: selectedProjectType || undefined,
    });
  };

  if (loadingClient) {
    return (
      <div className="p-6 space-y-4 max-w-5xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!client) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <p className="text-muted-foreground">Client not found.</p>
        <Link href="/clients"><Button variant="outline" className="mt-4">Back to Clients</Button></Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-3">
        <Link href="/clients">
          <Button variant="ghost" size="icon" data-testid="button-back-clients">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-client-name">{client.name}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{client.industry || "No industry specified"}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Globe className="h-4 w-4 text-muted-foreground" />
            <div>
              <p className="text-xs text-muted-foreground">Country</p>
              <p className="text-sm font-medium">{client.country || "Not set"}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <User className="h-4 w-4 text-muted-foreground" />
            <div>
              <p className="text-xs text-muted-foreground">Contact</p>
              <p className="text-sm font-medium">{client.contactName || "Not set"}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Mail className="h-4 w-4 text-muted-foreground" />
            <div>
              <p className="text-xs text-muted-foreground">Email</p>
              <p className="text-sm font-medium">{client.contactEmail || "Not set"}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {client.notes && (
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Notes</p>
            <p className="text-sm">{client.notes}</p>
          </CardContent>
        </Card>
      )}

      {/* Rollup dashboard across this client's inventories */}
      {hasData && (
        <Card data-testid="client-rollup">
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">Emissions across all inventories</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Total footprint</p>
                <p className="text-3xl font-bold tabular-nums" data-testid="rollup-total">{tt(rollTotal)} <span className="text-base font-medium text-muted-foreground">tCO2e</span></p>
                <p className="text-xs text-muted-foreground">market-based · {roll.inventories} {roll.inventories === 1 ? "inventory" : "inventories"}</p>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <div>
                  <p className="text-xs text-muted-foreground">Signed off</p>
                  <p className="text-xl font-semibold tabular-nums" data-testid="rollup-approved">{roll.approved}/{roll.inventories}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">In review</p>
                  <p className="text-xl font-semibold tabular-nums" data-testid="rollup-awaiting">{roll.awaitingApproval}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Data quality</p>
                <p className="text-xl font-semibold tabular-nums" data-testid="rollup-quality">{roll.qualityScore != null ? `${roll.qualityScore.toFixed(1)}/5` : "—"}</p>
                <p className="text-xs text-muted-foreground">weighted by emissions</p>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Scope split</span>
                <span>S1 {tt(scope1)} · S2 {tt(scope2)} · S3 {tt(scope3)} t</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" data-testid="rollup-scope-bar">
                <div className="h-full bg-orange-500" style={{ width: `${pct(scope1)}%` }} title={`Scope 1: ${pct(scope1)}%`} />
                <div className="h-full bg-sky-500" style={{ width: `${pct(scope2)}%` }} title={`Scope 2: ${pct(scope2)}%`} />
                <div className="h-full bg-emerald-500" style={{ width: `${pct(scope3)}%` }} title={`Scope 3: ${pct(scope3)}%`} />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-between flex-wrap gap-4">
        <h2 className="text-lg font-semibold">Projects</h2>
        {canWrite && <Dialog open={projectDialogOpen} onOpenChange={setProjectDialogOpen}>
          <DialogTrigger asChild>
            <Button data-testid="button-add-project">
              <Plus className="h-4 w-4 mr-1" /> New Project
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Project for {client.name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreateProject} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="proj-name">Project Name *</Label>
                <Input id="proj-name" name="name" required placeholder="FY2025 GHG Inventory" data-testid="input-project-name" />
              </div>
              <ProjectTypeSelector
                value={selectedProjectType}
                onChange={setSelectedProjectType}
              />
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="proj-start">Period Start *</Label>
                  <Input id="proj-start" name="periodStart" type="date" required data-testid="input-project-start" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="proj-end">Period End *</Label>
                  <Input id="proj-end" name="periodEnd" type="date" required data-testid="input-project-end" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="proj-baseline">Baseline Year</Label>
                <Input id="proj-baseline" name="baselineYear" placeholder="2020" data-testid="input-project-baseline" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="proj-notes">Notes</Label>
                <Textarea id="proj-notes" name="notes" data-testid="input-project-notes" />
              </div>
              <Button type="submit" className="w-full" disabled={createProjectMutation.isPending} data-testid="button-submit-project">
                {createProjectMutation.isPending ? "Creating..." : "Create Project"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>}
      </div>

      {loadingProjects ? (
        <div className="space-y-3">
          {[1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : !clientProjects.length ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FolderKanban className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground">No projects yet for this client.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {clientProjects.map((project) => (
            <Card
              key={project.id}
              className="cursor-pointer hover-elevate"
              onClick={() => navigate(`/projects/${project.id}`)}
              data-testid={`card-project-${project.id}`}
            >
              <CardContent className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10">
                    <FolderKanban className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{project.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {project.reportingPeriodStart} to {project.reportingPeriodEnd}
                    </p>
                    {project.projectType && (
                      <div className="mt-0.5">
                        <ProjectTypeBadge typeId={project.projectType} />
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {(() => {
                    const r = rowByProject.get(project.id);
                    if (!r || r.entryCount === 0) return <span className="text-xs text-muted-foreground">No data yet</span>;
                    const sb = signoffBadge[r.signoff] ?? signoffBadge.draft;
                    return (
                      <>
                        <div className="text-right" data-testid={`project-footprint-${project.id}`}>
                          <p className="text-sm font-semibold tabular-nums">{tt(r.totalMarketT)} t</p>
                          <p className="text-[11px] text-muted-foreground">tCO2e</p>
                        </div>
                        <Badge variant={sb.variant}>{sb.label}</Badge>
                      </>
                    );
                  })()}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <PortalAccessCard clientId={client.id} clientName={client.name} />
    </div>
  );
}
