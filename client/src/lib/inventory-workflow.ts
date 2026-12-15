import type { EmissionEntry, EmissionFactor, Project } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import type { FactorRequestState } from "@shared/applied-factor";
import { boundaryReportLines } from "@shared/inventory-boundary";
import { buildValidationFindings, type ValidationFinding } from "./validation-findings";
import { generateFeasibilityAssessment } from "./feasibility";

export type LoadState = "loading" | "error" | "success";
export function projectSelectionState(id: string | null, projects: Project[] | undefined, state: LoadState, allowAll = false) {
  if (!id || (allowAll && id === "all")) return "none";
  if (state !== "success") return state;
  return projects?.some(p => p.id === id) ? "ready" : "unavailable";
}
export const projectHref = (id: string) => `/projects/${encodeURIComponent(id)}`;
export const workflowLinks = (id: string) => {
  const project = encodeURIComponent(id);
  return {
    project: projectHref(id),
    dashboard: `/projects/${project}/dashboard`,
    walkthrough: `/projects/${project}/walkthrough`,
    disclosures: `/projects/${project}/disclosures`,
    compare: `/projects/${project}/compare`,
    boundary: `/projects/${project}/boundary`,
    plan: `/data-planner?project=${project}`,
    screening: `/projects/${project}/scope3-screening`,
    guided: `/guided?project=${project}`,
    csv: `/import?project=${project}&mode=csv`,
    pdf: `/import?project=${project}&mode=pdf`,
    review: `/data-validation?project=${project}`,
    reductions: `/reduction-targets?project=${project}`,
    reports: `/reports?project=${project}`,
  };
};

export type SetupStepStatus = "done" | "attention" | "todo" | "loading";
export interface SetupStep {
  key: "company" | "plan" | "boundary" | "collect" | "verify" | "report";
  title: string;
  short: string;
  href: string;
  status: SetupStepStatus;
  detail: string;
  required: boolean;
}

/**
 * The ordered setup path for one inventory: Company → Plan & boundary →
 * Add data (Scope 1→2→3) → Data check → Report. Status is derived from data
 * that already exists (project fields, the saved boundary, entries, checks) —
 * no separate progress is stored, and no step hard-blocks the others, so the
 * user can still hop anywhere. "attention" means the step is reachable but has
 * something open (boundary undecided, a data error).
 */
export function buildSetupSteps({
  project, records, entriesKnown, boundary, checksAvailable, errors,
}: {
  project: Project; records: EmissionEntry[]; entriesKnown: boolean;
  boundary: Record<string, { status: string }>; checksAvailable: boolean; errors: number;
}): SetupStep[] {
  const links = workflowLinks(project.id);
  const scopeDecided = (s: number) => !!boundary[`scope:${s}`] || Object.keys(boundary).some(k => k.startsWith(`category:${s}:`));
  const scopesDecided = [1, 2, 3].filter(scopeDecided).length;
  const scopeInScope = (s: number) => {
    const sd = boundary[`scope:${s}`]?.status;
    if (sd === "excluded" || sd === "not_relevant") {
      return Object.keys(boundary).some(k => k.startsWith(`category:${s}:`) && boundary[k].status === "applicable");
    }
    return true;
  };
  const applicableScopes = [1, 2, 3].filter(scopeInScope);
  const scopeHasEntry = (s: number) => records.some(e => e.scope === s);
  const companyDone = !!project.country?.trim();
  const planStarted = Object.keys(boundary).length > 0;
  const boundaryDone = scopesDecided === 3;
  const hasEntries = records.length > 0;
  const collectDone = entriesKnown && hasEntries && applicableScopes.every(scopeHasEntry);

  return [
    {
      key: "company", title: "Company setup", short: "Company", href: links.project, required: true,
      status: companyDone ? "done" : "todo",
      detail: companyDone ? `Location: ${project.country}` : "Add your location so factors match",
    },
    {
      key: "plan", title: "Plan data collection", short: "Plan data", href: links.plan, required: true,
      status: planStarted ? "done" : "todo",
      detail: planStarted ? "Plan saved — edit on the boundary" : "List what applies to you, so you only collect that",
    },
    {
      key: "boundary", title: "Set boundary", short: "Boundary", href: links.boundary, required: true,
      status: boundaryDone ? "done" : scopesDecided > 0 ? "attention" : "todo",
      detail: boundaryDone ? "All three scopes decided" : scopesDecided > 0 ? `${scopesDecided} of 3 scopes decided` : "Decide which scopes and categories apply",
    },
    {
      key: "collect", title: "Add data", short: "Add data", href: links.project, required: true,
      status: !entriesKnown ? "loading" : collectDone ? "done" : hasEntries ? "attention" : "todo",
      detail: !entriesKnown ? "Loading entries" : !hasEntries ? "Enter data for Scope 1, then 2, then 3" : collectDone ? `${records.length} entries across applicable scopes` : `${records.length} entries so far`,
    },
    {
      key: "verify", title: "Data check", short: "Check", href: links.review, required: false,
      status: !checksAvailable ? (hasEntries ? "loading" : "todo") : errors > 0 ? "attention" : hasEntries ? "done" : "todo",
      detail: !checksAvailable ? "Checks pending" : errors > 0 ? `${errors} to fix before reporting` : hasEntries ? "No blocking errors" : "Add data first",
    },
    {
      key: "report", title: "Create report", short: "Report", href: links.reports, required: false,
      status: project.lockedAt ? "done" : collectDone && checksAvailable && errors === 0 ? "todo" : "todo",
      detail: project.lockedAt ? "Signed off" : "Export a GHG Protocol report",
    },
  ];
}
export interface SetupSummary {
  done: number;
  total: number;
  pct: number;
}
/** A compact progress read for the stepper: how many setup steps are done. */
export function summarizeSetup(steps: SetupStep[]): SetupSummary {
  const total = steps.length;
  const done = steps.filter(s => s.status === "done").length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

export interface ReadinessItem {
  key: SetupStep["key"];
  label: string;
  status: SetupStepStatus;
  detail: string;
  href: string;
}
/**
 * What to settle before signing off, drawn from the same setup steps. The
 * report step is the sign-off itself, so it is left out. An item is open when
 * its step needs attention or has not been started; a step still loading is
 * reported as pending, not open, so sign-off is never discouraged on stale
 * data. This informs the sign-off; it does not hard-block it.
 */
export function signoffReadiness(steps: SetupStep[]): { items: ReadinessItem[]; openCount: number; ready: boolean } {
  const items = steps.filter(s => s.key !== "report").map(s => ({
    key: s.key, label: s.title, status: s.status, detail: s.detail, href: s.href,
  }));
  const openCount = items.filter(i => i.status === "attention" || i.status === "todo").length;
  return { items, openCount, ready: openCount === 0 };
}
export interface NextStep {
  title: string;
  cta: string;
  href: string;
  hint: string;
  tone: "do" | "review" | "done";
}
/**
 * The single next thing to do for one inventory, so the project page, its
 * dashboard and the report all point at the same action. It reads the ordered
 * setup steps and picks the first one that is not finished, routing data entry
 * to the guided walkthrough. A locked inventory points to the report; one with
 * only the report step left points to sign-off.
 */
export function nextStep(project: Project, steps: SetupStep[]): NextStep {
  const links = workflowLinks(project.id);
  if (project.lockedAt) {
    return { title: "Signed off", cta: "View the report", href: links.reports, hint: "This inventory is locked. Export or share the report.", tone: "done" };
  }
  const open = steps.find(s => s.status === "todo" || s.status === "attention");
  if (!open || open.key === "report") {
    return { title: "Review and sign off", cta: "Review & sign off", href: links.project, hint: "Your data is in. Review it, then lock the inventory and export.", tone: "review" };
  }
  switch (open.key) {
    case "company":
      return { title: "Finish the company setup", cta: "Set up the company", href: open.href, hint: open.detail, tone: "do" };
    case "plan":
      return { title: "Plan your data collection", cta: "Plan data collection", href: links.plan, hint: open.detail, tone: "do" };
    case "boundary":
      return { title: "Set your boundary", cta: "Set the boundary", href: links.boundary, hint: open.detail, tone: "do" };
    case "collect":
      return { title: "Add your data", cta: "Open the walkthrough", href: links.walkthrough, hint: open.detail, tone: "do" };
    case "verify":
      return { title: "Clear the data check", cta: "Run the data check", href: open.href, hint: open.detail, tone: "review" };
    default:
      return { title: open.title, cta: open.short, href: open.href, hint: open.detail, tone: "do" };
  }
}
export function findingHref(finding: ValidationFinding) {
  const entry = finding.entryIds[0];
  return entry
    ? `${projectHref(finding.projectId)}?entry=${encodeURIComponent(entry)}`
    : `${workflowLinks(finding.projectId).review}#finding-${encodeURIComponent(finding.id)}`;
}

/** Navigation and evidence of recorded work, never a compliance/completion score. */
export function buildInventoryWorkflow({
  project, entries, entriesState, report, checksState, factors, factorState, fallbackCountry,
}: {
  project: Project; entries?: EmissionEntry[]; entriesState: LoadState;
  report?: ProjectVerificationReport; checksState: LoadState;
  factors?: EmissionFactor[]; factorState: FactorRequestState; fallbackCountry?: string | null;
}) {
  const records = (entries || []).filter(e => e.projectId === project.id);
  const entriesKnown = entriesState === "success";
  const matchingReport = !!report && report.entries.length === records.length &&
    records.every(e => report.entries.some(r => r.entryId === e.id));
  const checksKnown = entriesKnown && checksState === "success" && matchingReport;
  const findings = entriesKnown ? buildValidationFindings({
    projects: [project], entries: records, factors, factorState,
    reports: checksKnown ? new Map([[project.id, report!]]) : new Map(),
  }) : [];
  const count = (group: ValidationFinding["group"]) => findings.filter(f => f.group === group).length;
  const errors = count("error");
  const reviews = count("review");
  const missingEvidence = checksKnown
    ? records.filter(e => report!.entries.find(r => r.entryId === e.id)?.checks.some(c => c.id === "evidence" && c.status === "warn")).length
    : null;
  const totalKg = entriesKnown && records.length && records.every(e => typeof e.totalCo2e === "number" && Number.isFinite(e.totalCo2e))
    ? records.reduce((sum, e) => sum + e.totalCo2e!, 0) : null;
  const assessment = entriesKnown
    ? generateFeasibilityAssessment(records.filter(e => Number.isFinite(e.totalCo2e)), project.country || fallbackCountry)
    : undefined;
  const links = workflowLinks(project.id);
  const checksAvailable = checksKnown && factorState === "success";
  const stageStatus = !entriesKnown ? entriesState === "error" ? "Data unavailable" : "Loading data"
    : !records.length ? "Add first entry"
    : !checksAvailable ? checksState === "error" || factorState === "error" ? "Checks unavailable" : "Checks pending"
    : errors ? `${errors} data issues` : reviews ? `${reviews} review questions` : "Checks available";
  const priorities = { error: 0, review: 1, info: 2, coverage: 3 };
  const actions = findings.filter(f => f.group !== "info" || f.id.startsWith("evidence-"))
    .sort((a, b) => priorities[a.group] - priorities[b.group]);
  return {
    links, records, entriesKnown, checksAvailable, totalKg, findings, actions,
    errors, reviews, missingEvidence, assessment,
    coverage: count("coverage"),
    estimates: records.filter(e => ["estimated", "extrapolated"].includes(e.dataQuality || "")).length,
    boundaryLines: boundaryReportLines(project.inventoryBoundary),
    stages: [
      { key: "collect", title: "Collect data", status: !entriesKnown ? stageStatus : records.length ? `${records.length} saved entries` : "No entries yet",
        purpose: "Add bills, activity records or estimates to this inventory. Entry counts do not prove complete coverage.", href: `${links.project}?collect=choose`, action: "Choose entry method" },
      { key: "review", title: "Review calculations & evidence", status: stageStatus,
        purpose: "Inspect the saved factor, units, source and supporting evidence. Automated checks are not human sign-off.", href: links.review, action: "Review this project" },
      { key: "plan", title: "Explore reductions", status: !entriesKnown ? stageStatus : assessment?.hasData ? `${assessment.recommendations.length} planning ideas` : "No tailored ideas estimated",
        purpose: "Explore the existing feasibility guidance and what-if tools. Estimated savings are not guaranteed or applied to saved emissions.", href: links.reductions, action: "Explore planning tools" },
      { key: "report", title: "Prepare a report", status: !entriesKnown || !records.length || !checksAvailable ? "Preparation needed" : errors || reviews || missingEvidence ? "Review open questions" : "Inspect reporting assumptions",
        purpose: "Review sources, boundary decisions and outstanding questions before exporting. No stage implies compliance or assurance.", href: links.reports, action: "Prepare this project's report" },
    ],
  };
}
