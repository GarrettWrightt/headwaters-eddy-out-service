import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, ListChecks } from "lucide-react";
import type { EmissionEntry, Project } from "@shared/schema";
import { useAuth } from "@/hooks/use-auth";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import InventoryBoundaryPanel from "@/components/inventory-boundary-panel";
import { InventoryStepper, ProjectAccessNotice } from "@/components/inventory-workspace";
import { workflowLinks } from "@/lib/inventory-workflow";

/**
 * Plan & boundary step: decide which scopes and categories apply to this
 * inventory. These decisions double as the collection plan — later steps only
 * ask for what is marked applicable. Reuses the boundary panel, given its own
 * page so it is a real, reachable step in the setup flow.
 */
export default function ProjectBoundary() {
  const { id } = useParams<{ id: string }>();
  const { canWrite } = useAuth();
  const projectQuery = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const entriesQuery = useQuery<EmissionEntry[]>({ queryKey: ["/api/projects", id, "entries"] });
  const project = projectQuery.data;

  if (projectQuery.isError || (!project && !projectQuery.isPending)) {
    return <div className="p-4 md:p-6"><ProjectAccessNotice state={projectQuery.isError ? "error" : "unavailable"} retry={() => void projectQuery.refetch()} /></div>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-6">
      {project && <InventoryStepper project={project} />}
      <div>
        <Link href={project ? workflowLinks(project.id).project : "/projects"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold"><ListChecks className="h-6 w-6 text-primary" /> Set your boundary</h1>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          Decide which scopes and categories apply before you collect data. Each decision is saved with its reason, so your report, disclosures and audit trail show what you included and why. This is also your collection plan: the next step only asks for what you mark applicable.
        </p>
      </div>

      <div className="rounded-lg border bg-muted/30 p-4" data-testid="boundary-explainer">
        <p className="text-sm font-medium">What is an inventory boundary, in plain terms?</p>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          It's the list of what counts as "yours" for this footprint. You say which sources to include — the gas you burn, the electricity you buy, your business travel — and which ones don't apply. Mark something "not relevant" and we stop asking about it, so later you only fill in what matters to you. Nothing is locked in; you can change any of it whenever you want.
        </p>
      </div>

      {!project || entriesQuery.isPending ? <Skeleton className="h-64 w-full" /> : (
        <>
          <InventoryBoundaryPanel project={project} entries={entriesQuery.data ?? []} canWrite={canWrite} defaultExpanded />
          <div className="flex flex-wrap gap-2">
            <Link href={workflowLinks(project.id).screening}><Button variant="outline" size="sm">Scope 3 relevance screening</Button></Link>
            <Link href={workflowLinks(project.id).walkthrough}><Button size="sm" className="gap-1" data-testid="button-boundary-continue">Continue to the walkthrough</Button></Link>
          </div>
        </>
      )}
    </div>
  );
}
