import { z } from "zod";
import { scopeCategories } from "./schema";

export const boundaryStatuses = {
  applicable: "Applicable",
  not_relevant: "Not relevant",
  excluded: "Intentionally excluded",
  awaiting_assessment: "Awaiting assessment",
} as const;
export type BoundaryDecision = {
  status: keyof typeof boundaryStatuses;
  reason: string;
  updatedAt: string;
  updatedBy: string;
};
export type InventoryBoundary = Record<string, BoundaryDecision>;
export const boundaryTargets = [1, 2, 3].flatMap(scope => [
  { key: `scope:${scope}`, scope, category: undefined as string | undefined, label: `Scope ${scope}` },
  ...scopeCategories[scope as 1 | 2 | 3].map(c => ({
    key: `category:${scope}:${c.key}`, scope, category: c.key, label: `Scope ${scope} — ${c.label}`,
  })),
]);
export const boundaryDecisionSchema = z.object({
  target: z.string().refine(key => boundaryTargets.some(t => t.key === key), "Unknown scope or category"),
  status: z.enum(["applicable", "not_relevant", "excluded", "awaiting_assessment"]),
  reason: z.string().trim().min(1, "Explain this decision").max(2000),
}).strict();

export function effectiveBoundary(boundary: InventoryBoundary | null | undefined, scope: number, category?: string) {
  return (category ? boundary?.[`category:${scope}:${category}`] : undefined) ?? boundary?.[`scope:${scope}`];
}

export const boundaryDisclaimer = "Boundary decisions document management's assessment, not automatic compliance or assurance. Category-specific decisions take precedence over scope decisions for coverage. All recorded entries remain in emissions totals, including entries in excluded or not relevant areas.";

export function boundaryReportLines(boundary?: InventoryBoundary | null): string[] {
  const lines = boundaryTargets.flatMap(t => {
    const d = boundary?.[t.key];
    return d ? [`${t.label}: ${boundaryStatuses[d.status]}. Reason: ${d.reason}`] : [];
  });
  return [lines.length ? "Recorded reporting-boundary decisions:" : "No explicit reporting-boundary decisions have been recorded; applicability cannot be inferred from entry counts.", ...lines, boundaryDisclaimer];
}
