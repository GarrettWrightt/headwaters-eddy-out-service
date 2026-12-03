/**
 * Assurance readiness. Limited assurance (now required under the EU CSRD, and
 * coming elsewhere) means an auditor must be able to trace every number to a
 * record. This scores how ready an inventory is and lists the gaps to close.
 */
export interface AssuranceEntry {
  id: string;
  scope: number;
  description: string;
  totalCo2e: number | null; // kg
  evidenceReference: string | null;
  verificationStatus: string | null;
  emissionFactorId: string | null;
  customFactorSource: string | null;
  factorSnapshot: unknown;
  dataQuality: string | null;
  uncertaintyPct: number | null;
}

export interface AssuranceCheck {
  id: string;
  label: string;
  severity: "blocker" | "important" | "advisory";
  passed: boolean;
  detail: string;
  entryIds: string[];
}

export interface AssuranceReadiness {
  score: number; // 0-100, emissions-weighted on the evidence checks
  grade: "Assurance-ready" | "Nearly ready" | "Gaps to close" | "Not ready";
  checks: AssuranceCheck[];
  signedOff: boolean;
  totalTco2e: number;
}

const T = (kg: number | null) => Math.max(0, (kg ?? 0) / 1000);

export function assessAssurance(opts: {
  entries: AssuranceEntry[];
  signedOff: boolean;
  boundaryDecisionCount: number;
  baseYear: string | null;
}): AssuranceReadiness {
  const { entries } = opts;
  const total = entries.reduce((s, e) => s + T(e.totalCo2e), 0);
  const withEmissions = entries.filter((e) => T(e.totalCo2e) > 0);
  const share = (subset: AssuranceEntry[]) => (total > 0 ? subset.reduce((s, e) => s + T(e.totalCo2e), 0) / total : 0);

  const noEvidence = withEmissions.filter((e) => !(e.evidenceReference && e.evidenceReference.trim()));
  const noFactorTrace = withEmissions.filter((e) => !e.emissionFactorId && !e.customFactorSource && !e.factorSnapshot);
  const unverified = withEmissions.filter((e) => (e.verificationStatus ?? "unverified") === "unverified");
  const estimated = withEmissions.filter((e) => (e.dataQuality ?? "") === "estimated");
  const noUncertainty = withEmissions.filter((e) => e.uncertaintyPct == null);

  const checks: AssuranceCheck[] = [
    { id: "signoff", label: "Inventory signed off and locked", severity: "blocker", passed: opts.signedOff, detail: opts.signedOff ? "A different approver signed off the inventory." : "Submit and have a second person approve the inventory before assurance.", entryIds: [] },
    { id: "evidence", label: "Every material entry has evidence", severity: "blocker", passed: noEvidence.length === 0, detail: noEvidence.length === 0 ? "All entries carry an evidence reference." : `${noEvidence.length} entries (${Math.round(share(noEvidence) * 100)}% of emissions) have no evidence reference. Add the invoice, meter or document.`, entryIds: noEvidence.map((e) => e.id) },
    { id: "factor_trace", label: "Every factor is traceable", severity: "blocker", passed: noFactorTrace.length === 0, detail: noFactorTrace.length === 0 ? "Each calculation names a library factor or a cited custom factor." : `${noFactorTrace.length} entries have no traceable factor.`, entryIds: noFactorTrace.map((e) => e.id) },
    { id: "boundary", label: "Reporting boundary documented", severity: "important", passed: opts.boundaryDecisionCount > 0, detail: opts.boundaryDecisionCount > 0 ? `${opts.boundaryDecisionCount} boundary decisions recorded.` : "Record which scopes and Scope 3 categories are in or out, with reasons (Scope 3 screening).", entryIds: [] },
    { id: "base_year", label: "Base year set", severity: "important", passed: !!opts.baseYear, detail: opts.baseYear ? `Base year ${opts.baseYear}.` : "Set a base year so restatements can be tracked.", entryIds: [] },
    { id: "verification", label: "Material emissions internally reviewed", severity: "important", passed: share(unverified) < 0.25, detail: share(unverified) < 0.25 ? `${Math.round((1 - share(unverified)) * 100)}% of emissions are at least internally reviewed.` : `${Math.round(share(unverified) * 100)}% of emissions are unverified. Review the largest entries.`, entryIds: unverified.map((e) => e.id) },
    { id: "estimates", label: "Estimates are a minority", severity: "advisory", passed: share(estimated) < 0.3, detail: share(estimated) < 0.3 ? "Estimates are a small share of the total." : `${Math.round(share(estimated) * 100)}% of emissions rest on estimates. Replace the largest with measured data.`, entryIds: estimated.map((e) => e.id) },
    { id: "uncertainty", label: "Uncertainty recorded", severity: "advisory", passed: noUncertainty.length === 0, detail: noUncertainty.length === 0 ? "Every entry has an uncertainty value." : `${noUncertainty.length} entries use the default uncertainty. Record the real range on the largest.`, entryIds: noUncertainty.map((e) => e.id) },
  ];

  // Score: emissions-weighted evidence and traceability drive it; other checks are flat deductions.
  const evidenceScore = total > 0 ? (1 - share(noEvidence)) * 45 + (1 - share(noFactorTrace)) * 25 + (1 - share(unverified)) * 10 : 0;
  const flat = (opts.signedOff ? 10 : 0) + (opts.boundaryDecisionCount > 0 ? 5 : 0) + (opts.baseYear ? 5 : 0);
  const score = Math.round(Math.max(0, Math.min(100, evidenceScore + flat)));
  const anyBlocker = checks.some((c) => c.severity === "blocker" && !c.passed);
  const grade: AssuranceReadiness["grade"] = anyBlocker ? (score >= 60 ? "Gaps to close" : "Not ready") : score >= 90 ? "Assurance-ready" : score >= 75 ? "Nearly ready" : "Gaps to close";
  return { score, grade, checks, signedOff: opts.signedOff, totalTco2e: Math.round(total * 100) / 100 };
}
