import type { EmissionEntry, EmissionFactor } from "./schema";
import { activityDenominator, convertActivity } from "./activity-units";

export type FactorRequestState = "loading" | "error" | "success";
export type FactorReference = Pick<EmissionFactor, "co2eFactor" | "unit" | "scope" | "source" | "isMarketBased" | "isLocationBased"> &
  Partial<Pick<EmissionFactor, "activityType" | "sourceYear" | "country" | "region" | "isCustom">>;
export interface AppliedFactor {
  kind: "catalog" | "custom" | "guided" | "direct" | "unknown";
  basis: "snapshot" | "saved-calculation" | "stored-custom" | "linked-library" | "direct" | "unavailable";
  state: "ready" | "loading" | "unavailable";
  name: string;
  value?: number;
  unit?: string;
  source: string;
  year?: string;
  geography: string;
  approach: string;
  notice?: string;
  activityQuantity?: number;
  activityUnit?: string;
  expectedKg?: number;
  conversionError?: string;
  split: number;
  gwp?: string;
  factorId?: string | null;
  factorVersion?: string | null;
  customLibrary?: boolean;
}
const numeric = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?";
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Read only the explicit saved calculation fields, never a new recommendation. */
export function savedFactorSnapshot(method: string | null | undefined) {
  const parts = (method || "").split(" | ");
  const field = (label: string) => parts.find(p => p.startsWith(label))?.slice(label.length).trim();
  const catalog = field("EF:");
  const custom = field("Custom EF:");
  const raw = catalog || custom;
  const match = raw?.match(new RegExp(`^(${numeric})\\s+(.+?)(?:\\s+\\((.*)\\))?$`, "i"));
  if (!match || !Number.isFinite(Number(match[1]))) return null;
  const source = field("Source:");
  const year = source?.match(/\b((?:19|20)\d{2})\s*$/)?.[1];
  return {
    value: Number(match[1]), unit: match[2], name: match[3],
    source, year, approach: field("Approach:"), custom: !catalog,
  };
}

export function resolveAppliedFactor(entry: EmissionEntry, linked?: FactorReference | null, request: FactorRequestState = "success"): AppliedFactor {
  const recorded = entry.factorSnapshot;
  if (recorded) {
    const direct = recorded.kind === "direct";
    const kind = direct ? "direct" : recorded.kind === "guided" ? "guided"
      : recorded.kind === "inline" ? "custom" : "catalog";
    const conversionMatches = direct || entry.activityUnit === recorded.conversion.inputUnit;
    return {
      kind, basis: "snapshot", state: "ready", name: recorded.name,
      value: recorded.value, unit: recorded.unit, source: recorded.source,
      year: recorded.year || undefined, geography: [recorded.country, recorded.region].filter(Boolean).join(" / ") || "Not recorded",
      approach: recorded.approach || "Not recorded", gwp: recorded.gwp,
      factorId: recorded.factorId, factorVersion: recorded.factorVersion,
      customLibrary: recorded.kind === "custom-library",
      split: recorded.allocation,
      activityQuantity: direct ? undefined : entry.activityData * recorded.conversion.multiplier,
      activityUnit: recorded.conversion.factorUnit,
      expectedKg: direct
        ? recorded.value * recorded.conversion.multiplier * recorded.allocation
        : entry.activityData * recorded.conversion.multiplier * recorded.value * recorded.allocation,
      conversionError: conversionMatches ? undefined : "The entered unit no longer matches the saved conversion basis.",
      notice: direct ? "Immutable supplied emissions total and conversion; no activity factor was applied."
        : "Historical factor and conversion details saved with this calculation; independent of the current library.",
    };
  }
  const split = finite(entry.percentageSplit) && entry.percentageSplit > 0 && entry.percentageSplit < 100 ? entry.percentageSplit / 100 : 1;
  const snapshot = savedFactorSnapshot(entry.calculationMethod);
  const sourceLine = (entry.calculationMethod || "").split(" | ").find(p => p.startsWith("Source:"))?.slice(7).trim();
  const direct = (entry.calculationMethod || "").match(new RegExp(`^Direct entry:\\s*(${numeric})\\s+(kgCO2e|tCO2e)`, "i"));
  const base = {
    split,
    geography: "Not recorded in the saved calculation",
    approach: snapshot?.approach || "Not recorded",
    source: snapshot?.source || entry.customFactorSource || sourceLine || "Source not recorded",
  };
  if ((entry.calculationMethod || "").startsWith("Direct entry")) {
    const expectedKg = direct ? Number(direct[1]) * (direct[2].toLowerCase() === "tco2e" ? 1000 : 1) * split : undefined;
    return { ...base, kind: "direct", basis: "direct", state: "ready", name: "Pre-calculated emissions — no activity factor",
      value: direct ? Number(direct[1]) : undefined, unit: direct?.[2], expectedKg,
      notice: "Legacy record: no complete structured historical snapshot. This is a supplied emissions total, not an activity quantity multiplied by a factor." };
  }
  const guided = /headwaters guided estimate/i.test(`${entry.customFactorSource || ""} ${snapshot?.source || ""}`);
  const kind: AppliedFactor["kind"] = entry.emissionFactorId && !snapshot?.custom ? "catalog" : guided ? "guided" : "custom";
  let result: AppliedFactor;
  if (snapshot) {
    result = { ...base, kind, basis: "saved-calculation", state: "ready",
      name: snapshot.name || (guided ? "Headwaters guided estimate" : "Saved custom factor"),
      value: snapshot.value, unit: snapshot.unit, year: snapshot.year,
      notice: "Legacy record: no complete structured historical snapshot. Factor value, unit and available source details come from the saved calculation, not a newly suggested factor." };
    if (linked) {
      result.geography = `${linked.country || linked.region || "Not specified"} (linked library record; geography was not snapshotted)`;
      if (linked.co2eFactor !== snapshot.value || linked.unit !== snapshot.unit) {
        result.notice += " The current library value/unit differs; the saved calculation is shown here and has not been replaced.";
      }
    } else if (entry.emissionFactorId) {
      result.notice += request === "loading" ? " Linked library details are loading."
        : request === "error" ? " Linked library details could not be loaded."
        : " The linked library record is unavailable; the saved factor is still shown.";
    }
  } else if (!entry.emissionFactorId && finite(entry.customEmissionFactor)) {
    result = { ...base, kind, basis: "stored-custom", state: "ready", name: guided ? "Headwaters guided estimate" : "Inline custom factor",
      value: entry.customEmissionFactor, unit: `kgCO2e/${entry.activityUnit}`,
      notice: "Legacy record: no complete structured historical snapshot. This factor is stored on the entry and applies per entered activity unit. No catalog factor ID is required." };
  } else if (entry.emissionFactorId && linked) {
    result = { ...base, kind: "catalog", basis: "linked-library", state: "ready",
      name: linked.activityType || "Linked library factor", value: linked.co2eFactor, unit: linked.unit, source: linked.source,
      year: linked.sourceYear || undefined, geography: linked.country || linked.region || "Not specified",
      approach: linked.isMarketBased ? "Market-based" : linked.isLocationBased ? "Location-based" : "Not specified",
      notice: "This is the record linked by the saved factor ID, not a recommendation. No historical factor snapshot was recorded, so its current value cannot prove what was used originally." };
  } else {
    return { ...base, kind: entry.emissionFactorId ? "catalog" : "unknown", basis: "unavailable",
      state: entry.emissionFactorId && request === "loading" ? "loading" : "unavailable",
      name: entry.emissionFactorId ? request === "loading" ? "Loading linked factor" : request === "error" ? "Factor lookup could not be completed" : "Linked factor unavailable" : "Calculation basis not recorded",
      notice: entry.emissionFactorId && request !== "success"
        ? "A loading or failed request is not evidence that this entry has no factor. Retry the lookup."
        : "The saved record does not provide enough information to reproduce the factor. Recover the original source before choosing a replacement; changing factors recalculates emissions." };
  }
  try {
    if (finite(result.value) && result.unit && finite(entry.activityData)) {
      result.activityQuantity = convertActivity(entry.activityData, entry.activityUnit, result.unit);
      result.activityUnit = activityDenominator(result.unit);
      result.expectedKg = result.activityQuantity * result.value * split;
    }
  } catch (error) {
    result.conversionError = (error as Error).message;
  }
  return result;
}

/** Report projection: never attribute today's metadata to a historical calculation. */
export function historicalReportFactor(entry: EmissionEntry, linked?: EmissionFactor): EmissionFactor {
  const applied = resolveAppliedFactor(entry, linked);
  const snapshot = entry.factorSnapshot;
  const factor = snapshot?.factor;
  const uncertain = !snapshot;
  return {
    id: snapshot?.factorVersion || `${entry.id}-legacy`,
    category: factor?.category || entry.scopeCategory, subcategory: factor?.subcategory ?? null,
    scope: factor?.scope ?? entry.scope, scopeCategory: factor?.scopeCategory ?? entry.scopeCategory,
    activityType: applied.name, unit: applied.unit || "Not recorded",
    co2Factor: factor?.co2Factor ?? 0, ch4Factor: factor?.ch4Factor ?? null, n2oFactor: factor?.n2oFactor ?? null,
    co2eFactor: applied.kind === "direct" ? 0 : applied.value ?? 0,
    source: `${applied.source}${uncertain ? applied.basis === "linked-library"
      ? " (current linked record; historical source unproven)" : " (legacy; incomplete historical details)"
      : applied.kind === "direct" ? " (direct emissions total; no factor)" : ""}`,
    sourceYear: applied.year ?? null,
    region: snapshot?.region || "Not historically recorded", country: snapshot?.country ?? null,
    methodology: snapshot?.methodology ?? entry.methodologyReference ?? null,
    isMarketBased: applied.basis !== "linked-library" && applied.approach === "Market-based",
    isLocationBased: applied.basis !== "linked-library" && applied.approach === "Location-based",
    gwpSource: snapshot?.gwp || entry.gwpSource || "Not recorded", notes: applied.notice ?? null,
    organizationId: factor?.organizationId ?? null, isCustom: snapshot?.kind === "custom-library" || applied.kind === "custom" || applied.kind === "guided",
    // Traceability as recorded at calculation time (absent for legacy snapshots).
    libraryId: factor?.libraryId ?? null, libraryVersion: factor?.libraryVersion ?? null,
    gasCoverage: factor?.gasCoverage ?? null, regionCode: factor?.regionCode ?? null,
    sourceLicense: factor?.sourceLicense ?? null, sourceUrl: factor?.sourceUrl ?? null,
    sourceFile: factor?.sourceFile ?? null, sourceFileSha256: factor?.sourceFileSha256 ?? null,
    sourceLocation: factor?.sourceLocation ?? null, dataYear: factor?.dataYear ?? null,
    isActive: factor?.isActive ?? false,
  };
}

export function describeHistoricalBasis(entry: EmissionEntry, linked?: EmissionFactor): string {
  const a = resolveAppliedFactor(entry, linked);
  const s = entry.factorSnapshot;
  return [
    `Basis: ${s ? s.kind : "Legacy; incomplete historical details"}`,
    `Name: ${a.name}`, `Value/unit: ${a.value ?? "Not recorded"} ${a.unit || ""}`,
    `Source/year: ${a.source} ${a.year || ""}`, `Geography: ${a.geography}`,
    `Method: ${a.basis === "linked-library" ? "Not historically recorded" : a.approach}`, `GWP: ${s?.gwp || entry.gwpSource || "Not recorded"}`,
    `Original factor ID: ${s ? s.factorId || "Not applicable" : entry.emissionFactorId || "Not recorded"}`,
    `Original factor version: ${s?.factorVersion || "Not recorded"}`,
    `Methodology: ${s?.methodology || entry.methodologyReference || "Not recorded"}`,
    ...(s ? [`Conversion: ${s.conversion.inputQuantity} ${s.conversion.inputUnit} × ${s.conversion.multiplier} = ${s.conversion.factorQuantity} ${s.conversion.factorUnit}`,
      `Allocation: ${s.allocation * 100}%`] : []),
    `Saved emissions: ${entry.totalCo2e ?? "Not recorded"} kgCO2e`,
    a.notice || "",
  ].join(" | ");
}
