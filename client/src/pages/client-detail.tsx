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
  Factory,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useState } from "react";
import { ProjectTypeSelector, ProjectTypeBadge } from "@/components/project-type-selector";
import type { Client, Project } from "@shared/schema";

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

  const clientProjects = projects?.filter((p) => p.clientId === id) || [];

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
                <Badge variant={project.status === "active" ? "default" : "secondary"}>
                  {project.status}
                </Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <PortalAccessCard clientId={client.id} clientName={client.name} />
    </div>
  );
}
