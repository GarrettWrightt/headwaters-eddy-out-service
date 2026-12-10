/**
 * Data verification engine — an automated, independent "double-check" of each
 * emission entry's data. This is intentionally separate from the emission
 * factor library: it re-validates the actual data that was entered (the math,
 * the completeness, the evidence, the plausibility) rather than trusting that a
 * factor was picked correctly.
 *
 * Pure & deterministic so it can run identically on the server (single source
 * of truth) and in unit tests. Works across all three scopes (streams).
 */
import type { EmissionEntry, EmissionFactor } from "./schema";
import { convertActivity, activityUnitsCompatible } from "./activity-units";
import { savedFactorSnapshot, resolveAppliedFactor } from "./applied-factor";

export type CheckStatus = "pass" | "warn" | "fail";

export interface VerificationCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

/**
 * Overall outcome of the double-check for a single entry:
 * - "failed"   → at least one hard check failed (data is wrong / unsound)
 * - "review"   → no failures, but one or more warnings need a human look
 * - "verified" → every automated check passed cleanly
 */
export type EntryDoubleCheckStatus = "verified" | "review" | "failed";

export interface EntryVerificationResult {
  entryId: string;
  scope: number;
  description: string;
  checks: VerificationCheck[];
  passed: number;
  warnings: number;
  failed: number;
  total: number;
  status: EntryDoubleCheckStatus;
}

export interface EntryVerificationContext {
  /** The library factor assigned to the entry, if any. */
  factor?: Pick<
    EmissionFactor,
    "co2eFactor" | "unit" | "isMarketBased" | "isLocationBased" | "scope" | "source"
  > | null;
  /** Number of supporting documents attached to this entry. */
  evidenceCount?: number;
  /** Median totalCo2e of sibling entries in the same scope category. */
  categoryMedianCo2e?: number | null;
  /** How many comparable entries exist in the same scope category (incl. self). */
  categorySampleSize?: number;
}

export interface ScopeVerificationSummary {
  scope: number;
  total: number;
  verified: number;
  review: number;
  failed: number;
}

export interface VerificationSummary {
  total: number;
  verified: number;
  review: number;
  failed: number;
  byScope: ScopeVerificationSummary[];
  checksTotal: number;
  checksPassed: number;
  /** Percentage of all checks that passed (0-100). */
  score: number;
}

export interface ProjectVerificationReport {
  entries: EntryVerificationResult[];
  summary: VerificationSummary;
}

/** Relative tolerance allowed between the stored and recomputed CO2e (1.5%). */
const CALC_TOLERANCE = 0.015;
/** Ratio beyond which an entry is flagged as a plausibility outlier. */
const OUTLIER_HIGH = 10;
const OUTLIER_LOW = 0.1;
/** Minimum comparable entries before a plausibility range-check is meaningful. */
const MIN_PLAUSIBILITY_SAMPLE = 4;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isDirectEntry(entry: EmissionEntry): boolean {
  if (entry.factorSnapshot) return entry.factorSnapshot.kind === "direct";
  return (entry.calculationMethod || "").startsWith("Direct entry");
}

/** The CO2e-per-unit factor actually used for this entry (custom or library). */
function effectiveFactor(
  entry: EmissionEntry,
  ctx: EntryVerificationContext,
): number | null {
  if (entry.factorSnapshot) {
    return entry.factorSnapshot.value * entry.factorSnapshot.conversion.multiplier;
  }
  const saved = savedFactorSnapshot(entry.calculationMethod);
  if (saved) {
    if (!activityUnitsCompatible(entry.activityUnit, saved.unit)) return null;
    return saved.value * convertActivity(1, entry.activityUnit, saved.unit);
  }
  if (isFiniteNumber(entry.customEmissionFactor) && entry.customEmissionFactor !== 0) {
    return entry.customEmissionFactor;
  }
  if (ctx.factor && isFiniteNumber(ctx.factor.co2eFactor)) {
    if (!activityUnitsCompatible(entry.activityUnit, ctx.factor.unit)) return null;
    return ctx.factor.co2eFactor * convertActivity(1, entry.activityUnit, ctx.factor.unit);
  }
  return null;
}

function checkCompleteness(entry: EmissionEntry, ctx: EntryVerificationContext): VerificationCheck {
  const problems: string[] = [];
  const direct = isDirectEntry(entry);

  if (!isFiniteNumber(entry.activityData) || entry.activityData <= 0) {
    problems.push("activity amount is missing or zero");
  }
  if (!entry.activityUnit || !entry.activityUnit.trim()) {
    problems.push("no unit of measure");
  }
  if (!entry.scopeCategory || !entry.scopeCategory.trim()) {
    problems.push("no scope category");
  }
  const hasFactor =
    direct ||
    entry.factorSnapshot != null ||
    savedFactorSnapshot(entry.calculationMethod) != null ||
    isFiniteNumber(entry.customEmissionFactor) ||
    (ctx.factor != null && isFiniteNumber(ctx.factor.co2eFactor));
  if (!hasFactor) {
    problems.push("no emission factor assigned");
  }

  if (problems.length > 0) {
    return {
      id: "completeness",
      label: "Complete record",
      status: "fail",
      detail: `Incomplete: ${problems.join(", ")}.`,
    };
  }
  return {
    id: "completeness",
    label: "Complete record",
    status: "pass",
    detail: "All required fields are present.",
  };
}

function checkCalculation(entry: EmissionEntry, ctx: EntryVerificationContext): VerificationCheck {
  if (entry.factorSnapshot) {
    const applied = resolveAppliedFactor(entry);
    const stored = entry.totalCo2e;
    const expected = applied.expectedKg;
    if (applied.conversionError || !isFiniteNumber(expected) || !isFiniteNumber(stored)) {
      return { id: "calculation", label: "Calculation integrity", status: "fail",
        detail: applied.conversionError || "The saved calculation or total is not finite." };
    }
    const matches = Math.abs(expected - stored) <= CALC_TOLERANCE * Math.max(Math.abs(expected), 1e-9);
    return { id: "calculation", label: "Calculation integrity", status: matches ? "pass" : "fail",
      detail: `Historical snapshot recalculation (${expected.toFixed(2)} kg) ${matches ? "matches" : "does not match"} the stored total (${stored.toFixed(2)} kg).` };
  }
  const recordedUnit = savedFactorSnapshot(entry.calculationMethod)?.unit;
  if (!isDirectEntry(entry) && recordedUnit &&
      !activityUnitsCompatible(entry.activityUnit, recordedUnit)) {
    return { id: "calculation", label: "Calculation integrity", status: "fail",
      detail: `The entered unit "${entry.activityUnit}" cannot be converted to the applied factor unit "${recordedUnit}". Inspect the saved calculation and source before correcting the activity or factor.` };
  }
  const stored = entry.totalCo2e;
  if (!isFiniteNumber(stored)) {
    return {
      id: "calculation",
      label: "Calculation integrity",
      status: "fail",
      detail: "No total CO₂e is stored for this entry.",
    };
  }

  if (isDirectEntry(entry)) {
    return {
      id: "calculation",
      label: "Calculation integrity",
      status: "pass",
      detail: `Direct CO₂e value (${stored.toFixed(2)} kg) — no recalculation required.`,
    };
  }

  const factor = effectiveFactor(entry, ctx);
  if (!savedFactorSnapshot(entry.calculationMethod) && entry.emissionFactorId && !isFiniteNumber(entry.customEmissionFactor)) {
    return { id: "calculation", label: "Calculation integrity", status: "warn",
      detail: "Legacy record: no historical factor snapshot was recorded. Today's linked library cannot prove or disprove the original calculation." };
  }
  if (factor == null) {
    return {
      id: "calculation",
      label: "Calculation integrity",
      status: "warn",
      detail: "Cannot recompute — no usable emission factor to check the math against.",
    };
  }

  const split =
    isFiniteNumber(entry.percentageSplit) &&
    entry.percentageSplit > 0 &&
    entry.percentageSplit < 100
      ? entry.percentageSplit / 100
      : 1;
  const expected = entry.activityData * factor * split;

  if (expected === 0 && stored === 0) {
    return {
      id: "calculation",
      label: "Calculation integrity",
      status: "pass",
      detail: "Recalculation matches the stored total.",
    };
  }

  const relDiff = Math.abs(expected - stored) / Math.max(Math.abs(expected), 1e-9);
  if (relDiff <= CALC_TOLERANCE) {
    return {
      id: "calculation",
      label: "Calculation integrity",
      status: "pass",
      detail: `Recalculation (${expected.toFixed(2)} kg) matches the stored total.`,
    };
  }
  return {
    id: "calculation",
    label: "Calculation integrity",
    status: "fail",
    detail: `Stored total (${stored.toFixed(2)} kg) does not match recalculation (${expected.toFixed(2)} kg from ${entry.activityData} × ${factor}${split !== 1 ? ` × ${entry.percentageSplit}%` : ""}).`,
  };
}

function checkEvidence(entry: EmissionEntry, ctx: EntryVerificationContext): VerificationCheck {
  const hasDoc = (ctx.evidenceCount ?? 0) > 0;
  const hasReference = !!(entry.evidenceReference && entry.evidenceReference.trim());
  if (hasDoc || hasReference) {
    const parts: string[] = [];
    if (hasDoc) parts.push(`${ctx.evidenceCount} document${ctx.evidenceCount === 1 ? "" : "s"}`);
    if (hasReference) parts.push("a written reference");
    return {
      id: "evidence",
      label: "Supporting evidence",
      status: "pass",
      detail: `Backed by ${parts.join(" and ")}.`,
    };
  }
  return {
    id: "evidence",
    label: "Supporting evidence",
    status: "warn",
    detail: "No supporting document or evidence reference is attached.",
  };
}

function checkProvenance(entry: EmissionEntry): VerificationCheck {
  const quality = entry.dataQuality || "measured";
  if (quality === "measured" || quality === "calculated") {
    return {
      id: "provenance",
      label: "Data provenance",
      status: "pass",
      detail:
        quality === "measured"
          ? "Primary data (direct metering or invoices)."
          : "Secondary data (calculated from records).",
    };
  }
  if (quality === "estimated") {
    return {
      id: "provenance",
      label: "Data provenance",
      status: "warn",
      detail: "Estimated from industry averages — acceptable but lower confidence.",
    };
  }
  if (quality === "extrapolated") {
    return {
      id: "provenance",
      label: "Data provenance",
      status: "warn",
      detail: "Extrapolated from partial data — confirm the scaling basis.",
    };
  }
  return {
    id: "provenance",
    label: "Data provenance",
    status: "warn",
    detail: `Unrecognised data quality ("${quality}").`,
  };
}

function checkPlausibility(entry: EmissionEntry, ctx: EntryVerificationContext): VerificationCheck {
  const stored = entry.totalCo2e;
  const median = ctx.categoryMedianCo2e;
  const sample = ctx.categorySampleSize ?? 0;

  // A figure the user entered directly, or one backed by an attached source
  // document, is taken as given. We do not tell people their own typed-in total
  // or their uploaded invoice looks unusual. Range-checking against the size of
  // other entries is for system-derived numbers with no external source behind
  // them, where an order-of-magnitude gap is more likely a unit slip or typo.
  if (isDirectEntry(entry)) {
    return {
      id: "plausibility",
      label: "Plausibility check",
      status: "pass",
      detail: "Entered directly, so taken as given rather than compared to other entries.",
    };
  }
  if ((ctx.evidenceCount ?? 0) > 0) {
    return {
      id: "plausibility",
      label: "Plausibility check",
      status: "pass",
      detail: "Backed by an attached source document, so taken as given rather than compared to other entries.",
    };
  }

  if (!isFiniteNumber(stored) || !isFiniteNumber(median) || median <= 0 || sample < MIN_PLAUSIBILITY_SAMPLE) {
    return {
      id: "plausibility",
      label: "Plausibility check",
      status: "pass",
      detail: "Not enough comparable entries to range-check — skipped.",
    };
  }

  const ratio = stored / median;
  if (ratio >= OUTLIER_HIGH) {
    return {
      id: "plausibility",
      label: "Plausibility check",
      status: "warn",
      detail: `Value is ${ratio.toFixed(1)}× the typical entry in this category — confirm it is not a unit or typo error.`,
    };
  }
  if (ratio <= OUTLIER_LOW) {
    return {
      id: "plausibility",
      label: "Plausibility check",
      status: "warn",
      detail: `Value is far below typical for this category (${(ratio * 100).toFixed(0)}% of the median) — confirm it is complete.`,
    };
  }
  return {
    id: "plausibility",
    label: "Plausibility check",
    status: "pass",
    detail: "In line with comparable entries in this category.",
  };
}

function checkFactorSuitability(entry: EmissionEntry, ctx: EntryVerificationContext): VerificationCheck {
  if (entry.factorSnapshot) ctx = { ...ctx, factor: entry.factorSnapshot.factor };
  const direct = isDirectEntry(entry);
  const hasCustom = isFiniteNumber(entry.customEmissionFactor);

  // Scope 2 has a specific GHG Protocol requirement: location- vs market-based.
  if (entry.scope === 2) {
    if (ctx.factor) {
      const tagged = ctx.factor.isMarketBased || ctx.factor.isLocationBased;
      if (!tagged) {
        return {
          id: "factor",
          label: "Factor suitability",
          status: "warn",
          detail: "Scope 2 factor isn't tagged location- or market-based — required for dual reporting.",
        };
      }
      const approach = ctx.factor.isMarketBased ? "market-based" : "location-based";
      const scopeNote =
        ctx.factor.scope && ctx.factor.scope !== 2
          ? ` (note: factor is tagged Scope ${ctx.factor.scope})`
          : "";
      return {
        id: "factor",
        label: "Factor suitability",
        status: ctx.factor.scope && ctx.factor.scope !== 2 ? "warn" : "pass",
        detail: `Uses a ${approach} factor${scopeNote}.`,
      };
    }
    if (direct || hasCustom) {
      return {
        id: "factor",
        label: "Factor suitability",
        status: "warn",
        detail: "Custom/direct Scope 2 value — confirm whether it is location- or market-based.",
      };
    }
  }

  if (direct) {
    return {
      id: "factor",
      label: "Factor suitability",
      status: "pass",
      detail: "Pre-calculated value entered directly.",
    };
  }
  if (hasCustom) {
    return {
      id: "factor",
      label: "Factor suitability",
      status: "pass",
      detail: "Uses a custom emission factor.",
    };
  }
  if (ctx.factor) {
    if (ctx.factor.scope && ctx.factor.scope !== entry.scope) {
      return {
        id: "factor",
        label: "Factor suitability",
        status: "warn",
        detail: `Assigned factor is tagged Scope ${ctx.factor.scope}, but this entry is Scope ${entry.scope}.`,
      };
    }
    return {
      id: "factor",
      label: "Factor suitability",
      status: "pass",
      detail: `Matched to a ${ctx.factor.source} factor; scope aligns.`,
    };
  }
  return {
    id: "factor",
    label: "Factor suitability",
    status: "warn",
    detail: "No library factor is linked to this entry.",
  };
}

function deriveStatus(checks: VerificationCheck[]): EntryDoubleCheckStatus {
  if (checks.some((c) => c.status === "fail")) return "failed";
  if (checks.some((c) => c.status === "warn")) return "review";
  return "verified";
}

/** Run the full double-check on a single entry. */
export function verifyEntry(
  entry: EmissionEntry,
  ctx: EntryVerificationContext = {},
): EntryVerificationResult {
  const checks: VerificationCheck[] = [
    checkCompleteness(entry, ctx),
    checkCalculation(entry, ctx),
    checkEvidence(entry, ctx),
    checkProvenance(entry),
    checkPlausibility(entry, ctx),
    checkFactorSuitability(entry, ctx),
  ];
  const passed = checks.filter((c) => c.status === "pass").length;
  const warnings = checks.filter((c) => c.status === "warn").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  return {
    entryId: entry.id,
    scope: entry.scope,
    description: entry.description,
    checks,
    passed,
    warnings,
    failed,
    total: checks.length,
    status: deriveStatus(checks),
  };
}

function median(values: number[]): number | null {
  const sorted = values.filter(isFiniteNumber).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Run the double-check across every entry in a project, wiring up per-category
 * plausibility context and producing a per-scope summary.
 */
export function runProjectVerification(
  entries: EmissionEntry[],
  factors: EmissionFactor[] = [],
  evidenceCountByEntry: Record<string, number> = {},
): ProjectVerificationReport {
  const factorById = new Map(factors.map((f) => [f.id, f]));

  // Median totalCo2e per scope category (for outlier detection).
  const byCategory = new Map<string, number[]>();
  for (const e of entries) {
    const key = `${e.scope}:${e.scopeCategory}`;
    const arr = byCategory.get(key) ?? [];
    if (isFiniteNumber(e.totalCo2e)) arr.push(e.totalCo2e);
    byCategory.set(key, arr);
  }
  const medianByCategory = new Map<string, number | null>();
  const sizeByCategory = new Map<string, number>();
  for (const [key, vals] of Array.from(byCategory.entries())) {
    medianByCategory.set(key, median(vals));
    sizeByCategory.set(key, vals.length);
  }

  const results = entries.map((entry) => {
    const key = `${entry.scope}:${entry.scopeCategory}`;
    const factor = entry.emissionFactorId ? factorById.get(entry.emissionFactorId) ?? null : null;
    return verifyEntry(entry, {
      factor,
      evidenceCount: evidenceCountByEntry[entry.id] ?? 0,
      categoryMedianCo2e: medianByCategory.get(key) ?? null,
      categorySampleSize: sizeByCategory.get(key) ?? 0,
    });
  });

  const byScope: ScopeVerificationSummary[] = [1, 2, 3].map((scope) => {
    const scopeResults = results.filter((r) => r.scope === scope);
    return {
      scope,
      total: scopeResults.length,
      verified: scopeResults.filter((r) => r.status === "verified").length,
      review: scopeResults.filter((r) => r.status === "review").length,
      failed: scopeResults.filter((r) => r.status === "failed").length,
    };
  });

  const checksTotal = results.reduce((s, r) => s + r.total, 0);
  const checksPassed = results.reduce((s, r) => s + r.passed, 0);

  const summary: VerificationSummary = {
    total: results.length,
    verified: results.filter((r) => r.status === "verified").length,
    review: results.filter((r) => r.status === "review").length,
    failed: results.filter((r) => r.status === "failed").length,
    byScope,
    checksTotal,
    checksPassed,
    score: checksTotal === 0 ? 100 : Math.round((checksPassed / checksTotal) * 100),
  };

  return { entries: results, summary };
}

export const DOUBLE_CHECK_STATUS_LABELS: Record<EntryDoubleCheckStatus, string> = {
  verified: "Passed double-check",
  review: "Needs review",
  failed: "Failed double-check",
};
