import { convertActivity, activityDenominator } from "../shared/activity-units";
import { createHash } from "node:crypto";
import type { EmissionFactor } from "../shared/schema";
import type { FactorSnapshot } from "../shared/factor-snapshot";

function calculationSnapshot(
  quantity: number, inputUnit: string, value: number, unit: string, source: string,
  kind: FactorSnapshot["kind"], factor?: EmissionFactor,
): FactorSnapshot {
  const direct = kind === "direct";
  const multiplier = direct ? (unit === "tCO2e" ? 1000 : 1) : convertActivity(1, inputUnit, unit);
  return {
    schemaVersion: 1, kind, factorId: factor?.id ?? null,
    factorVersion: factor ? `sha256:${createHash("sha256").update(JSON.stringify(Object.fromEntries(Object.entries(factor).sort(([a], [b]) => a.localeCompare(b))))).digest("hex")}` : null,
    factor: factor ? JSON.parse(JSON.stringify(factor)) : null,
    name: factor?.activityType ?? (direct ? "Pre-calculated emissions — no activity factor" : kind === "guided" ? "Headwaters guided estimate" : "Inline custom factor"),
    value, unit, source, year: factor?.sourceYear ?? null,
    country: factor?.country ?? null, region: factor?.region ?? null,
    approach: factor ? factor.isMarketBased ? "Market-based" : factor.isLocationBased ? "Location-based" : null : null,
    gwp: factor?.gwpSource || "AR5", methodology: factor?.methodology ?? null,
    conversion: { inputQuantity: quantity, inputUnit, factorQuantity: quantity * multiplier,
      factorUnit: direct ? "kgCO2e" : activityDenominator(unit), multiplier },
    allocation: 1,
  };
}

/**
 * Pure emission calculation functions extracted for testability.
 * All functions are deterministic and have no side effects.
 */

/**
 * Number of significant figures to which intermediate emission results are
 * rounded. IEEE 754 double precision provides ~15-17 significant digits;
 * trimming to 12 gives plenty of accuracy for emissions reporting while
 * eliminating accumulated floating-point noise (e.g. 0.1 + 0.2 surprises).
 */
export const SAFE_SIGNIFICANT_FIGURES = 12;

/**
 * Round a number to a safe number of significant figures.
 *
 * Returns 0 when the input is non-finite (NaN, Infinity, -Infinity) so that
 * downstream aggregation (sum/reduce) cannot poison totals with NaN.
 */
export function roundToSignificantFigures(
  value: number,
  sigFigs: number = SAFE_SIGNIFICANT_FIGURES,
): number {
  if (value === 0) return 0;
  if (!Number.isFinite(value)) return 0;
  const magnitude = Math.pow(
    10,
    sigFigs - Math.ceil(Math.log10(Math.abs(value))),
  );
  return Math.round(value * magnitude) / magnitude;
}

/**
 * Coerce a value to a finite number, returning a fallback (default 0) for
 * NaN/Infinity. Useful when defending against bad emission factor inputs.
 */
function toFiniteNumber(value: unknown, fallback: number = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export interface EmissionFactorInput {
  id?: string;
  co2Factor: number;
  ch4Factor: number;
  n2oFactor: number;
  co2eFactor: number;
  activityType: string;
  unit: string;
  source: string;
  sourceYear?: string | null;
  methodology?: string | null;
  isMarketBased?: boolean | null;
  isLocationBased?: boolean | null;
  gwpSource?: string | null;
}

export interface EmissionCalculationResult {
  co2_kg: number;
  ch4_kg: number;
  n2o_kg: number;
  co2e_kg: number;
  calcMethod: string;
  methodologyRef: string;
  gwpUsed: string;
  factorSnapshot?: FactorSnapshot | null;
}

/**
 * Calculate emissions using a standard emission factor.
 */
export function calculateWithEmissionFactor(
  activityData: number,
  activityUnit: string,
  ef: EmissionFactorInput
): EmissionCalculationResult {
  const safeActivity = convertActivity(toFiniteNumber(activityData), activityUnit, ef.unit);
  const co2_kg = roundToSignificantFigures(
    safeActivity * toFiniteNumber(ef.co2Factor),
  );
  const ch4_kg = roundToSignificantFigures(
    safeActivity * toFiniteNumber(ef.ch4Factor),
  );
  const n2o_kg = roundToSignificantFigures(
    safeActivity * toFiniteNumber(ef.n2oFactor),
  );
  const co2e_kg = roundToSignificantFigures(
    safeActivity * toFiniteNumber(ef.co2eFactor),
  );
  const gwpUsed = ef.gwpSource || "AR5";
  const approach = ef.isMarketBased ? "Market-based" : ef.isLocationBased ? "Location-based" : "Not recorded";

  // AR6 CH4 uses the non-fossil value (27) that the Emission Factors Hub specifies for combustion,
  // matching how the factor library combines per-gas factors.
  const GWP_SETS: Record<string, [number, number]> = { AR4: [25, 298], AR5: [28, 265], AR6: [27, 273] };
  const gwpSet = GWP_SETS[gwpUsed];
  const ch4Gwp = gwpSet ? gwpSet[0] : "n/a (CO2e total published)";
  const n2oGwp = gwpSet ? gwpSet[1] : "n/a (CO2e total published)";

  const calcMethod = [
    `Activity: ${activityData} ${activityUnit}`,
    `Factor activity: ${safeActivity} ${activityDenominator(ef.unit)} (converted from the entered unit when needed)`,
    `EF: ${ef.co2eFactor} ${ef.unit} (${ef.activityType})`,
    `Source: ${ef.source} ${ef.sourceYear || ""}`,
    `Approach: ${approach}`,
    `GWP: ${gwpUsed}`,
    `CO2: ${safeActivity} x ${ef.co2Factor || 0} = ${co2_kg.toFixed(6)} kg`,
    `CH4: ${safeActivity} x ${ef.ch4Factor || 0} = ${ch4_kg.toFixed(6)} kg (GWP=${ch4Gwp})`,
    `N2O: ${safeActivity} x ${ef.n2oFactor || 0} = ${n2o_kg.toFixed(6)} kg (GWP=${n2oGwp})`,
    `Total CO2e: ${co2e_kg.toFixed(6)} kgCO2e`,
  ].join(" | ");

  const methodologyRef = ef.methodology || `${ef.source} ${ef.sourceYear || ""}`;

  return { co2_kg, ch4_kg, n2o_kg, co2e_kg, calcMethod, methodologyRef, gwpUsed,
    factorSnapshot: calculationSnapshot(activityData, activityUnit, ef.co2eFactor, ef.unit, ef.source,
      (ef as EmissionFactor).isCustom ? "custom-library" : "catalog", ef as EmissionFactor) };
}

/**
 * Calculate emissions from a direct CO2e value (pre-calculated).
 * Supports kgCO2e and tCO2e inputs.
 */
export function calculateDirectCo2e(
  rawValue: number,
  unit: "kgCO2e" | "tCO2e",
  customFactorSource?: string
): EmissionCalculationResult {
  const safeRaw = toFiniteNumber(rawValue);
  const co2e_kg = roundToSignificantFigures(
    unit === "tCO2e" ? safeRaw * 1000 : safeRaw,
  );
  const co2_kg = co2e_kg;

  const calcMethod = [
    `Direct entry: ${rawValue} ${unit}`,
    unit === "tCO2e"
      ? `Converted: ${rawValue} tCO2e × 1000 = ${co2e_kg.toFixed(6)} kgCO2e`
      : `Value: ${co2e_kg.toFixed(6)} kgCO2e`,
    `Source: ${customFactorSource || "User provided"}`,
  ].join(" | ");

  const methodologyRef = `Direct entry: ${customFactorSource || "User provided pre-calculated value"}`;

  return { co2_kg, ch4_kg: 0, n2o_kg: 0, co2e_kg, calcMethod, methodologyRef, gwpUsed: "AR5",
    factorSnapshot: calculationSnapshot(rawValue, unit, rawValue, unit, customFactorSource || "User provided", "direct") };
}

/**
 * Calculate emissions using a custom emission factor provided by the user.
 */
export function calculateWithCustomFactor(
  activityData: number,
  activityUnit: string,
  customFactor: number,
  customFactorSource?: string
): EmissionCalculationResult {
  const co2e_kg = roundToSignificantFigures(
    toFiniteNumber(activityData) * toFiniteNumber(customFactor),
  );
  const co2_kg = co2e_kg;

  const calcMethod = [
    `Activity: ${activityData} ${activityUnit}`,
    `Custom EF: ${customFactor} kgCO2e/${activityUnit}`,
    `Source: ${customFactorSource || "User provided"}`,
    `Total CO2e: ${co2e_kg.toFixed(6)} kgCO2e`,
  ].join(" | ");

  const methodologyRef = `Custom factor: ${customFactorSource || "User provided"}`;

  return { co2_kg, ch4_kg: 0, n2o_kg: 0, co2e_kg, calcMethod, methodologyRef, gwpUsed: "AR5",
    factorSnapshot: calculationSnapshot(activityData, activityUnit, customFactor, `kgCO2e/${activityUnit}`,
      customFactorSource || "User provided", /headwaters guided estimate/i.test(customFactorSource || "") ? "guided" : "inline") };
}

/**
 * Apply a percentage split to emission values.
 * Used when activity data is shared across multiple entries.
 */
export function applyPercentageSplit(
  result: EmissionCalculationResult,
  percentageSplit: number,
  splitNotes?: string
): EmissionCalculationResult {
  if (percentageSplit <= 0 || percentageSplit >= 100) {
    return result;
  }

  const splitFactor = percentageSplit / 100;
  const preSplit = result.co2e_kg;

  const co2_kg = roundToSignificantFigures(result.co2_kg * splitFactor);
  const ch4_kg = roundToSignificantFigures(result.ch4_kg * splitFactor);
  const n2o_kg = roundToSignificantFigures(result.n2o_kg * splitFactor);
  const co2e_kg = roundToSignificantFigures(result.co2e_kg * splitFactor);

  let calcMethod = result.calcMethod + ` | Split: ${percentageSplit}% of ${preSplit.toFixed(6)} = ${co2e_kg.toFixed(6)} kgCO2e`;
  if (splitNotes) {
    calcMethod += ` (${splitNotes})`;
  }

  return { ...result, co2_kg, ch4_kg, n2o_kg, co2e_kg, calcMethod,
    factorSnapshot: result.factorSnapshot ? { ...result.factorSnapshot, allocation: result.factorSnapshot.allocation * splitFactor } : result.factorSnapshot };
}

/**
 * Determine the Scope 2 reporting method based on emission factors used.
 */
export function determineScope2Method(
  scope2Entries: Array<{ emissionFactorId?: string | null; factorSnapshot?: FactorSnapshot | null }>,
  factors: Array<{ id: string; isMarketBased?: boolean | null }>
): "location" | "market" | "both" {
  const hasMarketBased = scope2Entries.some((e) => {
    if (e.factorSnapshot) return e.factorSnapshot.approach === "Market-based";
    const f = factors.find((f) => f.id === e.emissionFactorId);
    return f?.isMarketBased;
  });
  return hasMarketBased ? "both" : "location";
}

/**
 * Aggregate emissions from a list of entries by scope.
 */
export function aggregateByScope(
  entries: Array<{ scope: number; totalCo2e?: number | null }>
): { scope1Total: number; scope2Total: number; scope3Total: number; grandTotal: number } {
  const safeAdd = (sum: number, e: { totalCo2e?: number | null }) =>
    sum + toFiniteNumber(e.totalCo2e ?? 0);
  const scope1Total = roundToSignificantFigures(
    entries.filter((e) => e.scope === 1).reduce(safeAdd, 0),
  );
  const scope2Total = roundToSignificantFigures(
    entries.filter((e) => e.scope === 2).reduce(safeAdd, 0),
  );
  const scope3Total = roundToSignificantFigures(
    entries.filter((e) => e.scope === 3).reduce(safeAdd, 0),
  );
  const grandTotal = roundToSignificantFigures(
    scope1Total + scope2Total + scope3Total,
  );
  return { scope1Total, scope2Total, scope3Total, grandTotal };
}
