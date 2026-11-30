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
    guided: `/guided?project=${project}`,
    csv: `/import?project=${project}&mode=csv`,
    pdf: `/import?project=${project}&mode=pdf`,
    review: `/data-validation?project=${project}`,
    reductions: `/reduction-targets?project=${project}`,
    reports: `/reports?project=${project}`,
  };
};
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
    unsigned: records.filter(e => !e.verificationStatus || e.verificationStatus === "unverified").length,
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
