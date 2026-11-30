import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FolderKanban, Search, Plus, Trash2, ArrowRight, AlertCircle, MapPin } from "lucide-react";
import { COUNTRY_LIST } from "@/lib/guided-questions";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ProjectTypeSelector, ProjectTypeBadge } from "@/components/project-type-selector";
import type { Project, Client } from "@shared/schema";

export default function Projects() {
  const [search, setSearch] = useState("");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user, canWrite, isAdmin } = useAuth();
  const isBusiness = user?.userType === "business";

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteProject, setDeleteProject] = useState<Project | null>(null);
  const [selectedClientId, setSelectedClientId] = useState("");

  useEffect(() => {
    if (isBusiness && user?.companyClientId) {
      setSelectedClientId(user.companyClientId);
    }
  }, [isBusiness, user?.companyClientId]);
  const [projectFormError, setProjectFormError] = useState("");
  const [selectedProjectType, setSelectedProjectType] = useState("");

  const { data: projects, isLoading: loadingProjects } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });
  const { data: clients } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const filtered = projects?.filter((p) => {
    const client = clients?.find((c) => c.id === p.clientId);
    const searchStr = `${p.name} ${client?.name || ""} ${p.status || ""}`.toLowerCase();
    return searchStr.includes(search.toLowerCase());
  });

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await apiRequest("POST", "/api/projects", data);
      return res.json();
    },
    onSuccess: (created: Project) => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      setCreateOpen(false);
      setSelectedClientId("");
      setProjectFormError("");
      setSelectedProjectType("");
      toast({ title: "Project created", description: created.name });
      import("@/lib/analytics").then(({ trackEvent }) => trackEvent("project_created"));
      navigate(`/projects/${created.id}`);
    },
    onError: (err: Error) => {
      setProjectFormError(err.message || "Failed to create project. Please check your inputs.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/projects/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      setDeleteProject(null);
      toast({ title: "Project deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Error deleting project", description: err.message, variant: "destructive" });
    },
  });

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProjectFormError("");
    const fd = new FormData(e.currentTarget);
    const effectiveClientId = selectedClientId || (isBusiness ? user?.companyClientId : undefined);
    if (!effectiveClientId) {
      setProjectFormError(isBusiness ? "Your company account is still loading. Please try again." : "Please select a client for this project.");
      return;
    }
    const name = fd.get("name") as string;
    if (!name?.trim()) {
      setProjectFormError("Project name is required.");
      return;
    }
    const periodStart = fd.get("periodStart") as string;
    const periodEnd = fd.get("periodEnd") as string;
    if (periodStart && periodEnd && periodStart > periodEnd) {
      setProjectFormError("Period start must be before period end.");
      return;
    }
    createMutation.mutate({
      clientId: effectiveClientId,
      name,
      reportingPeriodStart: periodStart,
      reportingPeriodEnd: periodEnd,
      baselineYear: (fd.get("baselineYear") as string) || undefined,
      notes: (fd.get("notes") as string) || undefined,
      projectType: selectedProjectType || undefined,
      country: (fd.get("country") as string) || undefined,
    });
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-projects-title">
            {isBusiness ? "My Projects" : "Projects"}
          </h1>
          <p className="text-muted-foreground mt-1">
            {isBusiness
              ? `${user?.companyName || "Your company"}'s GHG inventory projects`
              : `All GHG inventory projects across your clients`}
          </p>
        </div>
        {canWrite && <Dialog open={createOpen} onOpenChange={(v) => { setCreateOpen(v); if (!v) { setSelectedClientId(isBusiness && user?.companyClientId ? user.companyClientId : ""); setProjectFormError(""); setSelectedProjectType(""); } }}>
          <DialogTrigger asChild>
            <Button className="gap-2 shrink-0" data-testid="button-new-project">
              <Plus className="h-4 w-4" /> New Project
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {isBusiness
                  ? `New project for ${user?.companyName || user?.username}`
                  : "Create New Project"}
              </DialogTitle>
              <DialogDescription>
                {isBusiness
                  ? "Track your company's GHG emissions for a new reporting period."
                  : `Hi ${user?.username}, set up a new GHG inventory project for one of your clients.`}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 mt-2">
              {projectFormError && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5" data-testid="text-project-form-error">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {projectFormError}
                </div>
              )}
              {!isBusiness && (
              <div className="space-y-1.5">
                <Label htmlFor="client-select">Client *</Label>
                <Select value={selectedClientId} onValueChange={setSelectedClientId}>
                  <SelectTrigger id="client-select" data-testid="select-project-client">
                    <SelectValue placeholder="Select a client..." />
                  </SelectTrigger>
                  <SelectContent>
                    {clients?.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="proj-name">Project Name *</Label>
                <Input
                  id="proj-name"
                  name="name"
                  placeholder="e.g. Corporate GHG Emissions Report"
                  data-testid="input-project-name"
                />
              </div>

              <ProjectTypeSelector
                value={selectedProjectType}
                onChange={setSelectedProjectType}
              />

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="period-start">Period Start *</Label>
                  <Input
                    id="period-start"
                    name="periodStart"
                    type="date"
                    required
                    defaultValue={`${new Date().getFullYear()}-01-01`}
                    data-testid="input-period-start"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="period-end">Period End *</Label>
                  <Input
                    id="period-end"
                    name="periodEnd"
                    type="date"
                    required
                    defaultValue={`${new Date().getFullYear()}-12-31`}
                    data-testid="input-period-end"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="baseline-year">Baseline Year</Label>
                <Input
                  id="baseline-year"
                  name="baselineYear"
                  placeholder="e.g. 2023"
                  maxLength={4}
                  data-testid="input-baseline-year"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="proj-country" className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" /> Country / region
                </Label>
                <Select name="country">
                  <SelectTrigger id="proj-country" data-testid="select-project-country">
                    <SelectValue placeholder="Select country… (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRY_LIST.map((c) => (
                      <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Used to match location-specific emission factors.</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="notes">Notes</Label>
                <Textarea
                  id="notes"
                  name="notes"
                  placeholder="Optional context, boundary, methodology notes..."
                  rows={3}
                  data-testid="input-project-notes"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending} data-testid="button-submit-project">
                  {createMutation.isPending ? "Creating..." : "Create Project"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>}
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search projects or clients..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          data-testid="input-search-projects"
        />
      </div>

      {/* List */}
      {loadingProjects ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : !filtered?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <FolderKanban className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-1">
              {search ? "No projects found" : "No projects yet"}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              {search ? "Try adjusting your search." : "Create your first project to start tracking emissions."}
            </p>
            {!search && canWrite && (
              <Button onClick={() => setCreateOpen(true)} className="gap-2" data-testid="button-create-first-project-empty">
                <Plus className="h-4 w-4" /> New Project
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((project) => {
            const client = clients?.find((c) => c.id === project.clientId);
            return (
              <Card
                key={project.id}
                className="cursor-pointer hover-elevate group"
                onClick={() => navigate(`/projects/${project.id}`)}
                data-testid={`card-project-${project.id}`}
              >
                <CardContent className="flex items-center justify-between p-4 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 shrink-0">
                      <FolderKanban className="h-4 w-4 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{project.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {client?.name || "Unknown client"} &middot;{" "}
                        {project.reportingPeriodStart?.slice(0, 4)}
                        {project.reportingPeriodStart?.slice(0, 4) !== project.reportingPeriodEnd?.slice(0, 4)
                          ? `–${project.reportingPeriodEnd?.slice(0, 4)}`
                          : ""}
                      </p>
                      {project.projectType && (
                        <div className="mt-0.5">
                          <ProjectTypeBadge typeId={project.projectType} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant={project.status === "active" ? "default" : "secondary"}>
                      {project.status}
                    </Badge>
                    {isAdmin && <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteProject(project);
                      }}
                      data-testid={`button-delete-project-${project.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>}
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteProject} onOpenChange={(v) => { if (!v) setDeleteProject(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete project?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{deleteProject?.name}</strong> and all its emission entries will be permanently deleted.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-project">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteProject && deleteMutation.mutate(deleteProject.id)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete-project"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete Project"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
