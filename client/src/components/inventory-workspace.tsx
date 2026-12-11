import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import type { Client, Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { useAuth } from "@/hooks/use-auth";
import { buildInventoryWorkflow, findingHref, summarizeSetup, workflowLinks, type SetupStep } from "@/lib/inventory-workflow";
import { useInventorySetup } from "@/hooks/use-inventory-setup";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, AlertCircle, Circle, Loader2, Compass, TrendingUp } from "lucide-react";

const actionGroupLabel = (group: string) =>
  group === "error" ? "Data error" : group === "review" ? "Review question" : group === "coverage" ? "Coverage note" : "Evidence";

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
/** Which step owns the current route, so the stepper can highlight it. */
function currentStepKey(path: string, id: string): SetupStep["key"] | null {
  const p = `/projects/${id}`;
  if (path.startsWith("/data-planner")) return "plan";
  if (path === `${p}/boundary`) return "boundary";
  if (path.startsWith("/data-validation")) return "verify";
  if (path.startsWith("/reports") || path === `${p}/ghg-report` || path === `${p}/disclosures`) return "report";
  if (path === p || path === `${p}/walkthrough` || path.startsWith("/guided") || path.startsWith("/import") || path === `${p}/scope3-screening` || path === `${p}/category-3` || path === `${p}/data-collection`) return "collect";
  return null;
}

const STATUS_ICON = { done: Check, attention: AlertCircle, todo: Circle, loading: Loader2 } as const;
const STATUS_CLASS: Record<SetupStep["status"], string> = {
  done: "text-primary",
  attention: "text-amber-600 dark:text-amber-400",
  todo: "text-muted-foreground/60",
  loading: "text-muted-foreground",
};

/**
 * Persistent navigator for one inventory: the ordered setup path as clickable
 * steps with live status, so you can hop to any step from any project page
 * without hunting through menus. The step for the page you are on is marked
 * current. Lightweight — it reuses the already-cached entry and check queries.
 */
export function InventoryStepper({ project }: { project: Project }) {
  const [location] = useLocation();
  const { steps } = useInventorySetup(project);
  const summary = summarizeSetup(steps);
  const current = currentStepKey(location, project.id);

  return (
    <nav aria-label="Inventory setup steps" className="rounded-md border bg-card/40 p-2.5" data-testid="inventory-stepper">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
        <Link href={workflowLinks(project.id).project} className="text-sm font-medium break-words hover:underline" data-testid="stepper-project-name">{project.name}</Link>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">{project.reportingPeriodStart} – {project.reportingPeriodEnd}</span>
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${summary.pct}%` }} />
          </span>
          <span className="text-xs font-medium text-muted-foreground" data-testid="stepper-progress">{summary.done}/{summary.total} done</span>
        </div>
      </div>
      <ol className="flex flex-wrap items-stretch gap-1">
        {steps.map((step, i) => {
          const Icon = STATUS_ICON[step.status];
          const isCurrent = current === step.key;
          return (
            <li key={step.key} className="min-w-0 flex-1 basis-[7.5rem]">
              <Link
                href={step.href}
                aria-current={isCurrent ? "step" : undefined}
                title={step.detail}
                data-testid={`stepper-step-${step.key}`}
                className={`flex h-full items-start gap-2 rounded-md border px-2.5 py-2 transition-colors hover-elevate ${isCurrent ? "border-primary bg-primary/5" : "border-transparent"}`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${STATUS_CLASS[step.status]} ${step.status === "loading" ? "animate-spin" : ""}`} />
                <span className="min-w-0">
                  <span className={`block text-xs font-medium leading-tight ${isCurrent ? "text-foreground" : ""}`}>
                    <span className="text-muted-foreground">{i + 1}. </span>{step.short}
                  </span>
                  <span className="block truncate text-[11px] leading-tight text-muted-foreground">{step.detail}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Back-compat alias: existing pages import InventoryProjectNav. */
export function InventoryProjectNav({ project }: { project: Project }) {
  return <InventoryStepper project={project} />;
}
export function InventoryWorkspace({ project, reportPreparation = false }: { project: Project; reportPreparation?: boolean }) {
  const { canWrite } = useAuth();
  // Confirming an action checks it off this list. The set is kept in the
  // browser so a confirmed item stays cleared on reload; it is per-browser and
  // not a formal sign-off.
  const confirmedKey = `hw.confirmedActions.${project.id}`;
  const [confirmed, setConfirmed] = React.useState<Set<string>>(() => {
    try { const raw = localStorage.getItem(confirmedKey); return new Set(raw ? (JSON.parse(raw) as string[]) : []); }
    catch { return new Set<string>(); }
  });
  const [showConfirmed, setShowConfirmed] = React.useState(false);
  const setConfirmedState = (id: string, on: boolean) => {
    setConfirmed((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      try { localStorage.setItem(confirmedKey, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  };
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
    {!reportPreparation && <div className="flex flex-wrap gap-2">
      <Link href={model.links.walkthrough}><Button size="sm" className="gap-1" data-testid="button-start-walkthrough"><Compass className="h-4 w-4" /> Walk through Scope 1 → 3</Button></Link>
      <Link href={model.links.dashboard}><Button size="sm" variant="outline" className="gap-1" data-testid="button-project-dashboard"><TrendingUp className="h-4 w-4" /> Dashboard</Button></Link>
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
      {model.entriesKnown && <p>{model.estimates} estimated/extrapolated entries. An estimate is not automatically a calculation error.</p>}
      <p>Review the reporting period, method, original factor sources, coverage and assumptions before sharing. Exports contain recorded entries, including entries in excluded areas. Automated success is not human verification, compliance or audit readiness.</p>
      <details><summary className="cursor-pointer font-medium">Reporting boundary and exclusions</summary><ul className="mt-2 space-y-2 break-words">{model.boundaryLines.map((line, i) => <li key={i}>{line}</li>)}</ul></details>
      <InventoryProjectNav project={project} />
    </CardContent></Card>}
    {(() => {
      const openActions = model.actions.filter(f => !confirmed.has(f.id));
      const confirmedActions = model.actions.filter(f => confirmed.has(f.id));
      return <Card><CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
        <CardTitle className="text-base">Next actions for this inventory</CardTitle>
        {model.actions.length > 0 && <span className="shrink-0 text-xs text-muted-foreground" data-testid="actions-progress">{openActions.length === 0 ? "All confirmed" : `${openActions.length} to review`}</span>}
      </CardHeader><CardContent className="space-y-1">
        {!model.entriesKnown ? <p className="text-sm text-muted-foreground">Load saved data to see the next actions.</p>
          : !model.records.length ? <p className="text-sm text-muted-foreground">No entries are recorded yet. Collect source data first.</p>
          : !model.actions.length ? <p className="text-sm text-muted-foreground">{model.checksAvailable ? "Nothing to review right now." : "Wait for checks or retry before relying on a review result."}</p>
          : <>
            {openActions.length === 0 && <p className="py-1 text-sm text-muted-foreground" data-testid="actions-all-confirmed">Everything here is confirmed. Reopen an item below if you want another look.</p>}
            {openActions.map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 first:border-t-0" data-testid={`workflow-action-${f.id}`}>
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="outline" className="shrink-0">{actionGroupLabel(f.group)}</Badge>
                <span className="min-w-0 truncate text-sm font-medium">{f.title}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <Link className="text-sm underline underline-offset-4" href={findingHref(f)} data-testid={`inspect-action-${f.id}`}>Inspect</Link>
                {canWrite && <Button size="sm" onClick={() => setConfirmedState(f.id, true)} data-testid={`confirm-action-${f.id}`}><Check className="mr-1 h-4 w-4" />Confirm</Button>}
              </div>
            </div>)}
            {confirmedActions.length > 0 && <div className="pt-2">
              <button type="button" className="text-xs text-muted-foreground underline underline-offset-4" onClick={() => setShowConfirmed(v => !v)} data-testid="toggle-confirmed">{showConfirmed ? "Hide" : "Show"} confirmed ({confirmedActions.length})</button>
              {showConfirmed && <div className="mt-1">
                {confirmedActions.map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2" data-testid={`confirmed-action-${f.id}`}>
                  <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                    <Check className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate text-sm line-through">{f.title}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <Link className="text-sm underline underline-offset-4" href={findingHref(f)}>Inspect</Link>
                    {canWrite && <Button size="sm" variant="ghost" onClick={() => setConfirmedState(f.id, false)} data-testid={`reopen-action-${f.id}`}>Reopen</Button>}
                  </div>
                </div>)}
              </div>}
            </div>}
          </>}
      </CardContent></Card>;
    })()}
  </section>;
}
