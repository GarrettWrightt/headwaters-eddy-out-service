/**
 * Base-year recalculation check (GHG Protocol Corporate Standard, chapter 5).
 * Approval stores a snapshot of the inventory totals. When a reopened
 * inventory changes by more than the significance threshold, Headwaters flags
 * that the base year, and targets measured against it, need recalculating.
 */
export interface InventorySnapshot {
  at: string;
  scope1T: number;
  scope2LocationT: number;
  scope2MarketT: number;
  scope3T: number;
  totalMarketT: number;
  entryCount: number;
}

export interface RecalculationAssessment {
  status: "no_snapshot" | "unchanged" | "below_threshold" | "significant";
  thresholdPct: number;
  snapshotAt: string | null;
  deltaT: number;
  deltaPct: number | null;
  byScope: Array<{ scope: string; beforeT: number; afterT: number; deltaT: number }>;
  isBaseYear: boolean;
  message: string;
}

const r = (n: number) => Math.round(n * 1000) / 1000;

export function snapshotOf(s: { scope1T: number; scope2: { locationT: number; marketT: number }; scope3T: number; totalMarketT: number; entryCount: number }, at = new Date()): InventorySnapshot {
  return { at: at.toISOString(), scope1T: s.scope1T, scope2LocationT: s.scope2.locationT, scope2MarketT: s.scope2.marketT, scope3T: s.scope3T, totalMarketT: s.totalMarketT, entryCount: s.entryCount };
}

export function assessRecalculation(
  snapshot: InventorySnapshot | null | undefined,
  current: InventorySnapshot,
  thresholdPct: number,
  isBaseYear: boolean,
): RecalculationAssessment {
  if (!snapshot) {
    return { status: "no_snapshot", thresholdPct, snapshotAt: null, deltaT: 0, deltaPct: null, byScope: [], isBaseYear, message: "No signed-off version to compare against yet." };
  }
  const byScope = ([
    ["Scope 1", snapshot.scope1T, current.scope1T],
    ["Scope 2 (market)", snapshot.scope2MarketT, current.scope2MarketT],
    ["Scope 3", snapshot.scope3T, current.scope3T],
  ] as const).map(([scope, beforeT, afterT]) => ({ scope, beforeT, afterT, deltaT: r(afterT - beforeT) }));
  const deltaT = r(current.totalMarketT - snapshot.totalMarketT);
  const deltaPct = snapshot.totalMarketT > 0 ? (deltaT / snapshot.totalMarketT) * 100 : current.totalMarketT > 0 ? Infinity : 0;
  const unchanged = Math.abs(deltaT) < 0.0005 && byScope.every((s) => Math.abs(s.deltaT) < 0.0005);
  const significant = !unchanged && Math.abs(deltaPct) >= thresholdPct;
  const sign = deltaT > 0 ? "+" : "";
  const pctText = Number.isFinite(deltaPct) ? `${sign}${deltaPct.toFixed(1)}%` : "from zero";
  const status = unchanged ? "unchanged" : significant ? "significant" : "below_threshold";
  const message = status === "unchanged"
    ? "Totals match the signed-off version."
    : status === "significant"
      ? isBaseYear
        ? `The total changed ${pctText} (${sign}${deltaT.toFixed(2)} tCO2e) since sign-off, above your ${thresholdPct}% threshold. Recalculate the base year, record why (structural change, method change or error), and restate targets that use it.`
        : `The total changed ${pctText} (${sign}${deltaT.toFixed(2)} tCO2e) since sign-off, above your ${thresholdPct}% threshold. Disclose the restatement and its reason when you re-approve.`
      : `The total changed ${pctText} since sign-off, below your ${thresholdPct}% threshold. No recalculation is required, but the change stays in the audit trail.`;
  return { status, thresholdPct, snapshotAt: snapshot.at, deltaT, deltaPct: Number.isFinite(deltaPct) ? deltaPct : null, byScope, isBaseYear, message };
}

/** A project is its own base year when its reporting period starts in the base year. */
export function isBaseYearInventory(project: { baselineYear?: string | null; reportingPeriodStart: string | Date }): boolean {
  if (!project.baselineYear) return false;
  return String(project.reportingPeriodStart).slice(0, 4) === String(project.baselineYear).slice(0, 4);
}
