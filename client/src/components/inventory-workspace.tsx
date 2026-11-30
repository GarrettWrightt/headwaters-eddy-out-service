import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { Client, Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { useAuth } from "@/hooks/use-auth";
import { buildInventoryWorkflow, findingHref, workflowLinks } from "@/lib/inventory-workflow";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function ProjectAccessNotice({ state, retry }: {
  state: "loading" | "error" | "unavailable"; retry: () => void;
}) {
  return <Card data-testid="project-context-unavailable"><CardContent className="space-y-3 p-5" role={state === "loading" ? "status" : "alert"}>
    <h2 className="font-medium">{state === "loading" ? "Loading the selected project" : state === "error" ? "The project list could not be loaded" : "Selected project is unavailable"}</h2>
    <p className="text-sm text-muted-foreground">Your selected project has not been replaced with another project or a portfolio view.</p>
    {state !== "loading" && <Button variant="outline" onClick={retry}>Retry project lookup</Button>}
    <Link href="/projects"><Button variant="ghost">Choose an available project</Button></Link>
  </CardContent></Card>;
}
export function InventoryProjectNav({ project }: { project: Project }) {
  const links = workflowLinks(project.id);
  return <nav aria-label="Project inventory workflow" className="space-y-2 rounded-md border p-3 text-sm" data-testid="inventory-project-nav">
    <p className="font-medium break-words">{project.name} · {project.reportingPeriodStart} – {project.reportingPeriodEnd}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      <Link className="underline underline-offset-4" href={links.project}>Inventory workspace</Link>
      <Link className="underline underline-offset-4" href={links.review}>Review data</Link>
      <Link className="underline underline-offset-4" href={links.reductions}>Explore reductions</Link>
      <Link className="underline underline-offset-4" href={links.reports}>Prepare report</Link>
    </div>
  </nav>;
}
export function InventoryWorkspace({ project, reportPreparation = false }: { project: Project; reportPreparation?: boolean }) {
  const { canWrite } = useAuth();
  const entries = useQuery<EmissionEntry[]>({ queryKey: ["/api/projects", project.id, "entries"], staleTime: 0 });
  const checks = useQuery<ProjectVerificationReport>({ queryKey: ["/api/projects", project.id, "verification"], staleTime: 0 });
  const factors = useQuery<EmissionFactor[]>({ queryKey: ["/api/emission-factors"] });
  const clients = useQuery<Client[]>({ queryKey: ["/api/clients"] });
  const state = (q: { isError: boolean; isPending: boolean; isFetching: boolean }) => q.isError ? "error" as const : q.isPending || q.isFetching ? "loading" as const : "success" as const;
  const model = buildInventoryWorkflow({
    project, entries: entries.data, entriesState: state(entries), report: checks.data, checksState: state(checks),
    factors: factors.data, factorState: state(factors), fallbackCountry: clients.data?.find(c => c.id === project.clientId)?.country,
  });
  const retry = () => { void entries.refetch(); void checks.refetch(); void factors.refetch(); void clients.refetch(); };
  return <section className="min-w-0 space-y-4" data-testid="inventory-workspace">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">{reportPreparation ? "Report preparation" : "Your inventory workflow"}</h2>
        <p className="mt-1 text-sm text-muted-foreground break-words">{clients.data?.find(c => c.id === project.clientId)?.name} · {project.name} · {project.reportingPeriodStart} – {project.reportingPeriodEnd}</p></div>
      <Button size="sm" variant="outline" onClick={retry} data-testid="refresh-inventory-workspace">Refresh workflow</Button>
    </div>
    {!model.entriesKnown && <p className="rounded-md border p-3 text-sm" role={entries.isError ? "alert" : "status"}>{entries.isError ? "Saved entries could not be loaded. No zero total or all-clear result is inferred. Retry with Refresh workflow." : "Loading saved entries before assessing this inventory."}</p>}
    {model.entriesKnown && !model.checksAvailable && <div className="rounded-md border p-3 text-sm" role={checks.isError || factors.isError ? "alert" : "status"}>
      {checks.isError || factors.isError ? "Some checks or linked factor details could not be loaded." : "Checks are pending, refreshing, or do not yet match the saved entry list."} Known records remain inspectable, but no all-clear result is available. Use Refresh workflow to retry.
    </div>}
    {!reportPreparation && <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {model.stages.map((stage, i) => <Card key={stage.key} className="min-w-0" data-testid={`workflow-stage-${stage.key}`}>
        <CardHeader className="space-y-2 pb-2"><Badge variant="outline" className="w-fit">{i + 1} · {stage.status}</Badge><CardTitle className="text-base">{stage.title}</CardTitle></CardHeader>
        <CardContent className="space-y-3"><p className="text-xs text-muted-foreground">{stage.purpose}</p>
          <Link href={stage.key === "collect" && !canWrite ? model.links.project : stage.href} className="inline-block text-sm font-medium underline underline-offset-4" data-testid={`workflow-link-${stage.key}`}>{stage.key === "collect" && !canWrite ? "View saved entries" : stage.action}</Link>
        </CardContent>
      </Card>)}
    </div>}
    {canWrite && !reportPreparation && <div className="flex flex-wrap gap-2" aria-label="Collect project data">
      <Link href={`${model.links.project}?collect=manual`}><Button variant="outline" size="sm">Enter manually</Button></Link>
      <Link href={model.links.guided}><Button variant="outline" size="sm">Answer guided questions</Button></Link>
      <Link href={model.links.csv}><Button variant="outline" size="sm">Import CSV / Excel</Button></Link>
      <Link href={model.links.pdf}><Button variant="outline" size="sm">Extract text-based PDF</Button></Link>
    </div>}
    {!canWrite && <p className="text-xs text-muted-foreground">Read-only access: an editor or admin can add data and correct source records.</p>}
    {reportPreparation && <Card data-testid="report-preparation-summary"><CardContent className="space-y-3 p-4 text-sm">
      <p><strong>Saved data:</strong> {model.entriesKnown ? `${model.records.length} entries` : "Not available"} · <strong>Recorded emissions:</strong> {model.totalKg === null ? "Not available (empty, missing, or still loading)" : `${model.totalKg.toLocaleString(undefined, { maximumFractionDigits: 3 })} kgCO2e`}</p>
      <p><strong>Automated checks:</strong> {model.checksAvailable ? `${model.errors} data-error findings; ${model.reviews} review questions; ${model.missingEvidence} entries without supporting evidence` : "Not yet available; retry before relying on this summary"}</p>
      {model.entriesKnown && <p>{model.estimates} estimated/extrapolated entries · {model.unsigned} entries awaiting manual sign-off. Neither is automatically a calculation error.</p>}
      <p>Review the reporting period, method, original factor sources, coverage and assumptions before sharing. Exports contain recorded entries, including entries in excluded areas. Automated success is not human verification, compliance or audit readiness.</p>
      <details><summary className="cursor-pointer font-medium">Reporting boundary and exclusions</summary><ul className="mt-2 space-y-2 break-words">{model.boundaryLines.map((line, i) => <li key={i}>{line}</li>)}</ul></details>
      <InventoryProjectNav project={project} />
    </CardContent></Card>}
    <Card><CardHeader className="pb-2"><CardTitle className="text-base">Next actions for this inventory</CardTitle></CardHeader><CardContent className="space-y-3">
      {!model.entriesKnown ? <p className="text-sm text-muted-foreground">Load saved data to see the next actions.</p>
        : !model.records.length ? <p className="text-sm text-muted-foreground">No entries are recorded yet. Collect applicable source data first; an empty inventory is not a failed calculation.</p>
        : !model.actions.length ? <p className="text-sm text-muted-foreground">{model.checksAvailable ? "No calculation/data-error findings or review questions were found in these checks. Confirm coverage, assumptions and evidence before reporting; this is not formal assurance." : "Wait for checks or retry before relying on a review result."}</p>
        : model.actions.map(f => <div key={f.id} className="space-y-1 border-t pt-3 first:border-t-0 first:pt-0" data-testid={`workflow-action-${f.id}`}>
          <div className="flex flex-wrap gap-2"><Badge variant="outline">{f.group === "error" ? "Data error" : f.group === "review" ? "Review question" : f.group === "coverage" ? "Coverage note" : "Evidence"}</Badge><h3 className="text-sm font-medium">{f.title}</h3></div>
          <p className="text-xs text-muted-foreground">{f.reason}</p><p className="text-xs">{f.action}</p>
          <Link className="inline-block text-sm underline underline-offset-4" href={findingHref(f)}>Inspect {f.entryIds.length ? "saved entry" : "project findings"}</Link>
        </div>)}
      <p className="text-xs text-muted-foreground">Actions are ordered by calculation/data errors, review questions, evidence, then coverage. Saved quantities, factors and totals are not changed by this workflow.</p>
    </CardContent></Card>
  </section>;
}
