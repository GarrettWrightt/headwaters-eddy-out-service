import type { EmissionEntry, EmissionFactor, Project } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { resolveAppliedFactor, type FactorRequestState } from "@shared/applied-factor";
import { boundaryTargets, boundaryStatuses } from "@shared/inventory-boundary";

export type FindingGroup = "error" | "review" | "coverage" | "info";
export interface ValidationFinding {
  id: string; group: FindingGroup; title: string; reason: string; action: string;
  projectId: string; scope?: number; entryIds: string[];
}
export function buildValidationFindings({ projects, entries, factors, factorState, reports }: {
  projects: Project[]; entries: EmissionEntry[]; factors?: EmissionFactor[];
  factorState: FactorRequestState; reports: Map<string, ProjectVerificationReport>;
}): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const push = (projectId: string, finding: Omit<ValidationFinding, "projectId">) => findings.push({ projectId, ...finding });
  for (const project of projects) {
    const records = entries.filter(e => e.projectId === project.id);
    for (const target of boundaryTargets) {
      const decision = project.inventoryBoundary?.[target.key];
      if (!decision) continue;
      const matching = records.filter(e => e.scope === target.scope && (!target.category || e.scopeCategory === target.category));
      const excluded = decision.status === "excluded" || decision.status === "not_relevant";
      const conflict = excluded && matching.length > 0;
      push(project.id, {
        id: `boundary-${target.key}-${project.id}`, group: conflict ? "review" : excluded ? "info" : "coverage",
        scope: target.scope, entryIds: matching.map(e => e.id),
        title: `${target.label}: ${boundaryStatuses[decision.status]}${conflict ? " — recorded entries need review" : decision.status === "applicable" && !matching.length ? " — no entries recorded" : ""}`,
        reason: `${decision.reason} (${matching.length} recorded entries.)`,
        action: conflict ? "Resolve the boundary/data mismatch with your reviewer. These entries remain in totals; no data has been deleted or excluded from calculations."
          : excluded ? "Retain this rationale for review. A documented exclusion is not proof of compliance or assurance."
          : decision.status === "awaiting_assessment" ? "Assess this reporting boundary and update the decision. No calculation failure is inferred."
          : matching.length ? "Review whether the recorded data covers the applicable boundary; entry counts alone do not establish completeness."
          : "Collect data for this applicable area, or revise the boundary decision with a reason. Do not create a placeholder zero entry.",
      });
      if (target.category && decision.status === "applicable" &&
        ["excluded", "not_relevant"].includes(project.inventoryBoundary?.[`scope:${target.scope}`]?.status ?? "")) {
        push(project.id, {
          id: `boundary-parent-${target.key}-${project.id}`, group: "review", scope: target.scope, entryIds: [],
          title: `${target.label}: differs from the scope decision`,
          reason: "This category is marked applicable within a scope marked excluded or not relevant.",
          action: "Review and reconcile both decisions. Category-specific decisions take precedence for coverage; emissions totals are unchanged.",
        });
      }
    }
    if (!records.length) continue; // Empty inventories can still have explicit boundary decisions.
    for (const scope of [1, 2, 3]) {
      if (!project.inventoryBoundary?.[`scope:${scope}`] && !records.some(e => e.scope === scope)) push(project.id, {
        id: `coverage-${scope}-${project.id}`, group: "coverage", scope, entryIds: [],
        title: `Scope ${scope}: no entries recorded here`,
        reason: "This is an inventory-coverage note, not a failed calculation. A missing scope may be unfinished, not relevant, or intentionally excluded; this screen cannot determine applicability from entry counts.",
        action: "Review the project's reporting boundary. Add data only if applicable; no extra entry is needed where an exclusion or non-applicability is already documented.",
      });
    }
    const report = reports.get(project.id);
    for (const entry of records) {
      const applied = resolveAppliedFactor(entry, factors?.find(f => f.id === entry.emissionFactorId), factorState);
      const checks = report?.entries.find(e => e.entryId === entry.id)?.checks || [];
      const direct = applied.kind === "direct";
      const malformed = !Number.isFinite(entry.totalCo2e) || (!direct && (!Number.isFinite(entry.activityData) || !entry.activityUnit?.trim()));
      if (malformed) push(project.id, { id: `invalid-${entry.id}`, group: "error", entryIds: [entry.id], scope: entry.scope,
        title: "Required quantity, unit or emissions total is missing",
        reason: "A finite quantity, its unit, and a finite emissions total are needed to check this record. A blank value is not a zero.",
        action: "Inspect the original document and correct the entry's quantity/unit or recover its calculation before reporting." });
      const calculation = checks.find(c => c.id === "calculation");
      if (calculation && calculation.status !== "pass") push(project.id, {
        id: `calculation-${entry.id}`, group: calculation.status === "warn" || applied.basis === "linked-library" || applied.basis === "unavailable" ? "review" : "error",
        entryIds: [entry.id], scope: entry.scope, title: applied.basis === "linked-library" ? "Current library comparison differs — inspect original basis" : "Saved calculation needs correction",
        reason: `${calculation.detail}${applied.basis === "linked-library" ? " No historical snapshot exists, so a library update could explain the difference; this is not proof the original total was wrong." : ""}`,
        action: "Compare the original quantity, units, allocation and saved factor with the source document. This screen never replaces factors or rewrites totals.",
      });
      if (!entry.description?.trim() || entry.description.trim().length < 3) push(project.id, {
        id: `description-${entry.id}`, group: "review", entryIds: [entry.id],
        title: "Add a clearer activity description", reason: "A short or missing description makes this record difficult to identify; it does not by itself prove the emissions are wrong.",
        action: "Identify the source, site and period in the source record or its supporting documentation.",
      });
      if (!direct && entry.activityData === 0) push(project.id, { id: `zero-${entry.id}`, group: "review", entryIds: [entry.id],
        title: "Confirm zero activity", reason: "Zero can be intentional, but it can also mean a quantity was not entered.",
        action: "Compare against the source document and keep the zero if it accurately represents the reporting period." });
      if ((entry.totalCo2e ?? 0) < 0) push(project.id, { id: `negative-${entry.id}`, group: "review", entryIds: [entry.id],
        title: "Confirm negative emissions or adjustment", reason: "A negative total may represent an intentional correction or removal. It is not automatically invalid.",
        action: "Inspect the calculation and document the adjustment and reporting treatment." });
      if (applied.state === "unavailable" && (!entry.emissionFactorId || factorState === "success")) push(project.id, {
        id: `factor-${entry.id}`, group: "review", entryIds: [entry.id], title: applied.name,
        reason: applied.notice || "The original calculation basis could not be resolved.",
        action: "Recover the source and inspect the saved calculation before selecting any replacement factor. Replacing a factor changes emissions.",
      });
      const outlier = checks.find(c => c.id === "plausibility" && c.status === "warn");
      if (outlier) push(project.id, { id: `outlier-${entry.id}`, group: "review", entryIds: [entry.id],
        title: "Unusual value — confirm its context", reason: `${outlier.detail} A larger site, longer period or genuinely high activity can be valid.`,
        action: "Compare the quantity, unit, site and reporting period with comparable entries. Keep the record if the source supports it." });
      const factorCheck = checks.find(c => c.id === "factor" && c.status === "warn");
      if (factorCheck && applied.state === "ready") push(project.id, { id: `method-${entry.id}`, group: "review", entryIds: [entry.id],
        title: "Confirm factor suitability or reporting method", reason: `${factorCheck.detail} This is a review question, not a confirmed calculation error.`,
        action: "Inspect the saved factor's source, geography, year and Scope 2 method where relevant. Confirm it matches the activity and reporting boundary." });
    }
    const groups = new Map<string, EmissionEntry[]>();
    for (const e of records) {
      const key = JSON.stringify([e.scope, e.scopeCategory, e.description?.trim().toLowerCase(), e.activityData, e.activityUnit?.trim().toLowerCase(), e.totalCo2e]);
      groups.set(key, [...(groups.get(key) || []), e]);
    }
    for (const group of groups.values()) if (group.length > 1) push(project.id, {
      id: `duplicates-${group[0].id}`, group: "review", entryIds: group.map(e => e.id),
      title: `${group.length} possible duplicate records`,
      reason: "These records share scope, category, description, quantity/unit and saved emissions. Separate sites or billing periods may legitimately be identical.",
      action: "Compare each source reference and reporting period before removing anything. No record has been deleted automatically.",
    });
    const noEvidence = records.filter(e => report?.entries.find(r => r.entryId === e.id)?.checks.some(c => c.id === "evidence" && c.status === "warn"));
    if (noEvidence.length) push(project.id, { id: `evidence-${project.id}`, group: "info", entryIds: noEvidence.map(e => e.id),
      title: `${noEvidence.length} entries have no linked supporting evidence`,
      reason: "The evidence check found neither an attached document nor a written reference. This does not mean the calculation is incorrect.",
      action: "Add or retain invoices, meter readings or source references before external review. Inspect an entry below, then open its project to see Evidence Reference." });
    const estimates = records.filter(e => e.dataQuality === "estimated" || e.dataQuality === "extrapolated");
    if (estimates.length) push(project.id, { id: `estimates-${project.id}`, group: "info", entryIds: estimates.map(e => e.id),
      title: `${estimates.length} entries use estimates or extrapolation`,
      reason: "Estimates are identifiable inputs, not automatic errors. Their assumptions and factor sources should remain visible.",
      action: "Inspect the applied factor and source. Refine estimates when better evidence becomes available; do not relabel them as measured without evidence." });
    const unsigned = records.filter(e => !e.verificationStatus || e.verificationStatus === "unverified");
    if (unsigned.length) push(project.id, { id: `manual-${project.id}`, group: "info", entryIds: unsigned.map(e => e.id),
      title: `${unsigned.length} entries await manual sign-off`,
      reason: "Human sign-off and automated data checks are separate. Pending sign-off does not imply a failed calculation.",
      action: "Arrange the appropriate human review when ready. Automated checks do not provide formal verification or assurance." });
    const scope2 = records.filter(e => e.scope === 2).map(e => resolveAppliedFactor(e, factors?.find(f => f.id === e.emissionFactorId), factorState));
    if (scope2.some(a => /^market-based$/i.test(a.approach)) && !scope2.some(a => /^location-based$/i.test(a.approach)) && factorState === "success") push(project.id, {
      id: `scope2-method-${project.id}`, group: "coverage", entryIds: records.filter(e => e.scope === 2).map(e => e.id), scope: 2,
      title: "Review Scope 2 location-based coverage",
      reason: "Market-based data is recorded, but no location-based method was identified in the available saved/linked factor details. Unrecorded method metadata is not proof the inventory is invalid.",
      action: "Check the applicable Scope 2 reporting requirements and your existing inventory boundary; document the method or add a separate result only where needed.",
    });
  }
  return findings;
}
