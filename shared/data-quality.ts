/**
 * Data quality scoring for emission entries and whole inventories.
 *
 * Scores rate HOW a number was produced, not whether it is right: 1 is the
 * strongest basis (measured activity with a factor that fits the location),
 * 5 the weakest (an estimate with an unknown factor). Two inputs decide it:
 *
 *   Activity data  measured (meters, invoices) > calculated > estimated / extrapolated
 *   Factor fit     specific (matches the project's location, or a sourced
 *                  supplier-specific value) > proxy (another region) > spend-based
 *                  (dollars x industry average) > unknown (no traceable factor)
 *
 * The inventory score weights each entry by its emissions, so a large estimate
 * pulls the score down more than a small one. "Improvement priorities" rank
 * entries by how much emissions sit on a weak basis, which is where better data
 * changes the reported total most.
 */
import type { EmissionEntry, EmissionFactor } from "./schema";
import { rankFactorForLocation, type ProjectLocation } from "./locations";

export type ActivityBasis = "measured" | "calculated" | "estimated";
export type FactorFit = "specific" | "proxy" | "spend" | "unknown" | "direct";

export interface EntryQuality {
  entryId: string;
  score: 1 | 2 | 3 | 4 | 5;
  activity: ActivityBasis;
  factorFit: FactorFit;
  tco2e: number;
  reasons: string[];
  improvement: string | null;
}

export interface InventoryQuality {
  score: number | null;          // emissions-weighted, 1.0 to 5.0
  grade: "Strong" | "Good" | "Fair" | "Weak" | "Not enough data";
  totalTco2e: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, { entries: number; tco2e: number }>;
  byScope: Record<1 | 2 | 3, number | null>;
  entries: EntryQuality[];
  priorities: Array<EntryQuality & { description: string; weakTco2e: number; shareOfTotal: number }>;
}

const MATRIX: Record<Exclude<FactorFit, "direct">, Record<ActivityBasis, 1 | 2 | 3 | 4 | 5>> = {
  specific: { measured: 1, calculated: 2, estimated: 3 },
  proxy: { measured: 2, calculated: 3, estimated: 4 },
  spend: { measured: 4, calculated: 4, estimated: 5 },
  unknown: { measured: 4, calculated: 5, estimated: 5 },
};

const CURRENCY = /\b(usd|gbp|eur|\$|dollars?)\b/i;

function activityBasis(entry: Pick<EmissionEntry, "dataQuality">): ActivityBasis {
  const q = (entry.dataQuality || "").toLowerCase();
  if (q === "measured") return "measured";
  if (q === "calculated") return "calculated";
  return "estimated"; // estimated, extrapolated, or not recorded
}

/** Factor recorded at calculation time, or the linked library factor as a fallback. */
function factorFor(entry: EmissionEntry, linked?: EmissionFactor | null): EmissionFactor | null {
  return (entry.factorSnapshot?.factor as EmissionFactor | null | undefined) ?? linked ?? null;
}

export function scoreEntry(entry: EmissionEntry, location: ProjectLocation, linked?: EmissionFactor | null): EntryQuality {
  const activity = activityBasis(entry);
  const kind = entry.factorSnapshot?.kind;
  const factor = factorFor(entry, linked);
  const reasons: string[] = [];
  let fit: FactorFit;

  const spend = CURRENCY.test(entry.activityUnit || "") || CURRENCY.test(factor?.unit || "");
  if (kind === "direct" || (!entry.emissionFactorId && entry.customEmissionFactor == null && !factor)) {
    fit = "direct";
  } else if (spend) {
    fit = "spend";
    reasons.push("Spend-based: dollars multiplied by an industry-average factor.");
  } else if (kind === "guided") {
    fit = "unknown";
    reasons.push("Uses a guided default factor rather than a published, location-matched one.");
  } else if (factor && !factor.isCustom && (entry.emissionFactorId || kind === "catalog")) {
    const rank = rankFactorForLocation(factor, location);
    if (rank.match === "subnational" || rank.match === "country" || rank.match === "fallback") {
      fit = "specific";
      reasons.push(rank.match === "subnational" ? "Factor matches the project's grid region or province."
        : rank.match === "country" ? "Factor is published for the project's country."
        : "Factor is the national grid average for the project's country (lifecycle basis).");
    } else if (!location.country) {
      fit = "proxy";
      reasons.push("Project location is not set, so the factor's fit cannot be confirmed.");
    } else {
      fit = "proxy";
      reasons.push(`Factor is published for ${factor.region || "another region"}, used here as a proxy.`);
    }
    if (factor.gasCoverage === "ch4_n2o") reasons.push("Factor covers CH4 and N2O only; fuel CO2 must be entered separately.");
  } else {
    // Custom (inline or organisation) factor
    const source = entry.customFactorSource || factor?.source;
    fit = source && source.trim().length > 3 ? "specific" : "unknown";
    reasons.push(fit === "specific" ? `Custom factor with a stated source (${source}).` : "Custom factor without a stated source.");
  }

  let score: EntryQuality["score"];
  if (fit === "direct") {
    score = entry.evidenceReference ? 3 : 4;
    reasons.push(entry.evidenceReference ? "Pre-calculated total with an evidence reference." : "Pre-calculated total without evidence.");
  } else {
    score = MATRIX[fit][activity];
  }
  reasons.unshift(activity === "measured" ? "Activity data is measured (meter readings or invoices)."
    : activity === "calculated" ? "Activity data is calculated or derived." : "Activity data is estimated.");

  const improvement =
    score <= 1 ? null
    : fit === "spend" ? "Ask the supplier for quantities (kWh, litres, kg, km) or their own emissions figure, and replace the spend estimate."
    : fit === "unknown" ? "Pick a published factor from the library, or record the source of the custom factor."
    : fit === "direct" ? "Attach the source document, or re-enter the activity and factor so the calculation is traceable."
    : fit === "proxy" && !location.country ? "Set the project location so Headwaters can match a local factor."
    : fit === "proxy" ? "Switch to a factor published for the project's location."
    : activity !== "measured" ? "Replace the estimate with metered or invoiced quantities."
    : null;

  return { entryId: entry.id, score, activity, factorFit: fit, tco2e: Math.max(0, (entry.totalCo2e || 0) / 1000), reasons, improvement };
}

const gradeFor = (score: number | null): InventoryQuality["grade"] =>
  score == null ? "Not enough data" : score <= 1.75 ? "Strong" : score <= 2.5 ? "Good" : score <= 3.5 ? "Fair" : "Weak";

function weighted(items: EntryQuality[]): number | null {
  const total = items.reduce((s, e) => s + e.tco2e, 0);
  if (total <= 0) return items.length ? Math.round((items.reduce((s, e) => s + e.score, 0) / items.length) * 10) / 10 : null;
  return Math.round((items.reduce((s, e) => s + e.score * e.tco2e, 0) / total) * 10) / 10;
}

export function scoreInventory(
  entries: EmissionEntry[],
  location: ProjectLocation,
  factorsById: Map<string, EmissionFactor> = new Map(),
  maxPriorities = 5,
): InventoryQuality {
  const scored = entries.map((e) => scoreEntry(e, location, e.emissionFactorId ? factorsById.get(e.emissionFactorId) : null));
  const totalTco2e = scored.reduce((s, e) => s + e.tco2e, 0);
  const distribution = { 1: { entries: 0, tco2e: 0 }, 2: { entries: 0, tco2e: 0 }, 3: { entries: 0, tco2e: 0 }, 4: { entries: 0, tco2e: 0 }, 5: { entries: 0, tco2e: 0 } };
  for (const e of scored) { distribution[e.score].entries++; distribution[e.score].tco2e += e.tco2e; }
  const byScope = { 1: null, 2: null, 3: null } as InventoryQuality["byScope"];
  for (const scope of [1, 2, 3] as const) {
    const subset = scored.filter((_, i) => entries[i].scope === scope);
    byScope[scope] = subset.length ? weighted(subset) : null;
  }
  const byId = new Map(entries.map((e) => [e.id, e]));
  const priorities = scored
    .filter((e) => e.improvement && e.score >= 2)
    .map((e) => ({
      ...e,
      description: byId.get(e.entryId)?.description || "",
      // Emissions resting on a weak basis: weight by distance from the best score.
      weakTco2e: e.tco2e * ((e.score - 1) / 4),
      shareOfTotal: totalTco2e > 0 ? e.tco2e / totalTco2e : 0,
    }))
    .sort((a, b) => b.weakTco2e - a.weakTco2e)
    .slice(0, maxPriorities);
  const score = weighted(scored);
  return { score, grade: gradeFor(score), totalTco2e, distribution, byScope, entries: scored, priorities };
}
