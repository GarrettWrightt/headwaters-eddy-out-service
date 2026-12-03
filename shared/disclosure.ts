/**
 * One inventory, many disclosures.
 *
 * summarizeInventory() turns a project's entries, Scope 2 instruments and
 * profile into the figures disclosure frameworks ask for. buildDisclosures()
 * maps those figures onto each framework's emissions datapoints and reports
 * what is ready and what is missing.
 *
 * Datapoint lists cover the greenhouse gas and energy items of each framework,
 * not their full narrative requirements (governance, strategy, transition plans).
 */
import type { EmissionEntry, Project, Scope2Instrument } from "./schema";
import { instrumentQualityCriteria, scopeCategories } from "./schema";
import { convertActivity } from "./activity-units";
import type { InventoryQuality } from "./data-quality";

const T = (kg: number | null | undefined) => (Number.isFinite(kg as number) ? (kg as number) / 1000 : 0);
const splitOf = (e: EmissionEntry) => (e.percentageSplit && e.percentageSplit > 0 && e.percentageSplit < 100 ? e.percentageSplit / 100 : 1);
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export const consolidationApproaches = {
  operational_control: "Operational control",
  financial_control: "Financial control",
  equity_share: "Equity share",
} as const;

// ── Scope 2: location- and market-based ────────────────────────────────────

export interface InstrumentAssessment {
  id: string;
  description: string;
  mwh: number;
  qualifies: boolean;
  failedCriteria: string[];
}

export interface Scope2Result {
  locationT: number;
  marketT: number;
  electricityMwh: number;
  coveredMwh: number;
  instrumentT: number;
  residualProxyUsed: boolean;
  renewableMwh: number;
  instruments: InstrumentAssessment[];
  notes: string[];
}

export function assessInstrument(i: Scope2Instrument): InstrumentAssessment {
  const failed = (Object.keys(instrumentQualityCriteria) as Array<keyof typeof instrumentQualityCriteria>)
    .filter((k) => !(i.quality || {})[k])
    .map((k) => instrumentQualityCriteria[k]);
  return { id: i.id, description: i.description, mwh: i.mwh, qualifies: failed.length === 0, failedCriteria: failed };
}

/**
 * Market-based Scope 2 per the GHG Protocol hierarchy: qualifying contractual
 * instruments first, then a residual factor for uncovered electricity. The
 * library has no residual-mix factors, so uncovered electricity uses the
 * location-based intensity of the entries and the result says so.
 */
export function scope2(entries: EmissionEntry[], instruments: Scope2Instrument[]): Scope2Result {
  const s2 = entries.filter((e) => e.scope === 2);
  const electricity = s2.filter((e) => e.scopeCategory === "purchased_electricity");
  const other = s2.filter((e) => e.scopeCategory !== "purchased_electricity");
  const notes: string[] = [];

  const locationT = s2.reduce((s, e) => s + T(e.totalCo2e), 0);
  const elecLocationT = electricity.reduce((s, e) => s + T(e.totalCo2e), 0);
  let kwh = 0;
  let unconverted = 0;
  for (const e of electricity) {
    try { kwh += convertActivity(e.activityData, e.activityUnit, "kWh") * splitOf(e); } catch { unconverted++; }
  }
  if (unconverted) notes.push(`${unconverted} electricity entr${unconverted === 1 ? "y is" : "ies are"} not in energy units, so ${unconverted === 1 ? "it is" : "they are"} left at the location-based value.`);
  const electricityMwh = kwh / 1000;

  const assessed = instruments.map(assessInstrument);
  const qualifying = instruments.filter((_, i) => assessed[i].qualifies);
  const qualifyingMwh = qualifying.reduce((s, i) => s + i.mwh, 0);
  const coveredMwh = Math.min(qualifyingMwh, electricityMwh);
  const scale = qualifyingMwh > 0 ? coveredMwh / qualifyingMwh : 0;
  if (qualifyingMwh > electricityMwh && electricityMwh > 0) notes.push(`Qualifying instruments (${round(qualifyingMwh, 1)} MWh) exceed recorded electricity (${round(electricityMwh, 1)} MWh); the excess is not applied.`);
  if (assessed.some((a) => !a.qualifies)) notes.push("Instruments that fail a quality criterion are listed but do not reduce market-based emissions.");

  const instrumentT = qualifying.reduce((s, i) => s + i.mwh * 1000 * (i.emissionFactor || 0) * scale, 0) / 1000;
  const uncoveredMwh = electricityMwh - coveredMwh;
  const locationIntensity = kwh > 0 ? (elecLocationT * 1000) / kwh : 0; // kg per kWh
  const residualT = (uncoveredMwh * 1000 * locationIntensity) / 1000;
  const residualProxyUsed = uncoveredMwh > 0.0005;
  if (residualProxyUsed) notes.push("No residual-mix factor is available in the library, so uncovered electricity uses the location-based grid average. Residual mixes are usually higher, so market-based Scope 2 may be understated; disclose this.");

  const unconvertedT = electricity.reduce((s, e) => {
    try { convertActivity(e.activityData, e.activityUnit, "kWh"); return s; } catch { return s + T(e.totalCo2e); }
  }, 0);
  const marketT = other.reduce((s, e) => s + T(e.totalCo2e), 0) + instrumentT + residualT + unconvertedT;
  const renewableMwh = qualifying.filter((i) => (i.emissionFactor || 0) === 0).reduce((s, i) => s + i.mwh * scale, 0);

  return {
    locationT: round(locationT), marketT: round(marketT), electricityMwh: round(electricityMwh, 3),
    coveredMwh: round(coveredMwh, 3), instrumentT: round(instrumentT), residualProxyUsed,
    renewableMwh: round(renewableMwh, 3), instruments: assessed, notes,
  };
}

// ── Inventory summary ──────────────────────────────────────────────────────

export interface InventorySummary {
  period: { start: string; end: string };
  baseYear: string | null;
  location: string | null;
  consolidationApproach: string | null;
  scope1T: number;
  scope2: Scope2Result;
  scope3T: number;
  scope3ByCategory: Array<{ number: number; key: string; label: string; tco2e: number; entries: number }>;
  totalLocationT: number;
  totalMarketT: number;
  gasesT: { co2: number; ch4: number; n2o: number };
  intensity: {
    perRevenue: { location: number; market: number; unit: string } | null;
    perEmployee: { location: number; market: number } | null;
    perFloorArea: { location: number; market: number; unit: string } | null;
  };
  dataQualityScore: number | null;
  verifiedShare: number;
  entryCount: number;
  factorSources: string[];
}

export function summarizeInventory(
  project: Project,
  entries: EmissionEntry[],
  instruments: Scope2Instrument[],
  quality?: Pick<InventoryQuality, "score"> | null,
  locationLabel?: string | null,
): InventorySummary {
  const scope1T = round(entries.filter((e) => e.scope === 1).reduce((s, e) => s + T(e.totalCo2e), 0));
  const s2 = scope2(entries, instruments);
  const s3 = entries.filter((e) => e.scope === 3);
  const scope3T = round(s3.reduce((s, e) => s + T(e.totalCo2e), 0));
  const scope3ByCategory = scopeCategories[3].map((c) => {
    const items = s3.filter((e) => e.scopeCategory === c.key);
    return { number: Number(c.key.match(/^cat(\d+)_/)?.[1] || 0), key: c.key, label: c.label, tco2e: round(items.reduce((s, e) => s + T(e.totalCo2e), 0)), entries: items.length };
  });
  const totalLocationT = round(scope1T + s2.locationT + scope3T);
  const totalMarketT = round(scope1T + s2.marketT + scope3T);
  const gasesT = {
    co2: round(entries.reduce((s, e) => s + T(e.co2Emissions), 0)),
    ch4: round(entries.reduce((s, e) => s + T(e.ch4Emissions), 0), 6),
    n2o: round(entries.reduce((s, e) => s + T(e.n2oEmissions), 0), 6),
  };
  const revenueM = project.revenue && project.revenue > 0 ? project.revenue / 1e6 : null;
  const totalT = entries.reduce((s, e) => s + T(e.totalCo2e), 0);
  const verifiedT = entries.filter((e) => ["third_party_verified", "assured"].includes(e.verificationStatus || "")).reduce((s, e) => s + T(e.totalCo2e), 0);
  const sources = new Set<string>();
  for (const e of entries) {
    const snap = e.factorSnapshot;
    if (snap?.source) sources.add(`${snap.source}${snap.year ? ` ${snap.year}` : ""}`);
    else if (e.customFactorSource) sources.add(e.customFactorSource);
  }
  return {
    period: { start: project.reportingPeriodStart, end: project.reportingPeriodEnd },
    baseYear: project.baselineYear || null,
    location: locationLabel || null,
    consolidationApproach: project.consolidationApproach || null,
    scope1T, scope2: s2, scope3T, scope3ByCategory, totalLocationT, totalMarketT, gasesT,
    intensity: {
      perRevenue: revenueM ? { location: round(totalLocationT / revenueM, 4), market: round(totalMarketT / revenueM, 4), unit: `tCO2e per million ${project.revenueCurrency || "USD"}` } : null,
      perEmployee: project.employeeCount && project.employeeCount > 0 ? { location: round(totalLocationT / project.employeeCount, 4), market: round(totalMarketT / project.employeeCount, 4) } : null,
      perFloorArea: project.floorArea && project.floorArea > 0 ? { location: round(totalLocationT / project.floorArea, 6), market: round(totalMarketT / project.floorArea, 6), unit: `tCO2e per ${project.floorAreaUnit === "ft2" ? "ft²" : "m²"}` } : null,
    },
    dataQualityScore: quality?.score ?? null,
    verifiedShare: totalT > 0 ? round(verifiedT / totalT, 4) : 0,
    entryCount: entries.length,
    factorSources: [...sources].sort(),
  };
}

// ── Framework mapping ──────────────────────────────────────────────────────

export type DatapointStatus = "ready" | "missing" | "optional" | "review";
export interface Datapoint {
  id: string;
  label: string;
  value: string | number | null;
  unit?: string;
  required: boolean;
  status: DatapointStatus;
  note?: string;
}
export interface FrameworkDisclosure {
  key: string;
  name: string;
  scopeNote: string;
  readiness: number; // share of required datapoints that are ready
  datapoints: Datapoint[];
}

type DP = Omit<Datapoint, "status"> & { status?: DatapointStatus };
const ready = (n: number | null | undefined) => n != null && Number.isFinite(n);

function finalize(dps: DP[]): Datapoint[] {
  return dps.map((d) => ({
    ...d,
    status: d.status ?? (d.value != null && d.value !== "" ? "ready" : d.required ? "missing" : "optional"),
  }));
}

function common(s: InventorySummary) {
  const hasS2 = s.scope2.locationT > 0 || s.scope2.electricityMwh > 0;
  const marketNote = s.scope2.residualProxyUsed ? "Uncovered electricity uses the location-based average (no residual mix available); disclose this." : undefined;
  return {
    period: { id: "period", label: "Reporting period", value: `${s.period.start} to ${s.period.end}`, required: true },
    boundary: { id: "boundary", label: "Organisational boundary (consolidation approach)", value: s.consolidationApproach ? consolidationApproaches[s.consolidationApproach as keyof typeof consolidationApproaches] ?? s.consolidationApproach : null, required: true, note: "Set it under Organisation profile." },
    method: { id: "method", label: "Calculation standard", value: "GHG Protocol Corporate Standard", required: true },
    scope1: { id: "scope1", label: "Gross Scope 1 emissions", value: s.entryCount ? s.scope1T : null, unit: "tCO2e", required: true },
    scope2Location: { id: "scope2_location", label: "Gross Scope 2 emissions, location-based", value: s.entryCount ? s.scope2.locationT : null, unit: "tCO2e", required: true, note: hasS2 ? undefined : "No Scope 2 entries recorded; confirm none apply." },
    scope2Market: { id: "scope2_market", label: "Gross Scope 2 emissions, market-based", value: s.entryCount ? s.scope2.marketT : null, unit: "tCO2e", required: true, status: (s.scope2.residualProxyUsed ? "review" : undefined) as DatapointStatus | undefined, note: marketNote },
    scope3: { id: "scope3", label: "Gross Scope 3 emissions", value: s.entryCount ? s.scope3T : null, unit: "tCO2e", required: true },
    totalLocation: { id: "total_location", label: "Total emissions (location-based Scope 2)", value: s.entryCount ? s.totalLocationT : null, unit: "tCO2e", required: true },
    totalMarket: { id: "total_market", label: "Total emissions (market-based Scope 2)", value: s.entryCount ? s.totalMarketT : null, unit: "tCO2e", required: true },
    intensityRevenue: { id: "intensity_revenue", label: "GHG intensity per revenue (location / market)", value: s.intensity.perRevenue ? `${s.intensity.perRevenue.location} / ${s.intensity.perRevenue.market}` : null, unit: s.intensity.perRevenue?.unit ?? "tCO2e per million revenue", required: true, note: s.intensity.perRevenue ? undefined : "Add annual revenue under Organisation profile." },
    electricity: { id: "electricity", label: "Electricity consumption", value: s.scope2.electricityMwh || null, unit: "MWh", required: true },
    renewable: { id: "renewable", label: "Renewable electricity from qualifying instruments", value: s.scope2.renewableMwh, unit: "MWh", required: false },
    baseYear: { id: "base_year", label: "Base year", value: s.baseYear, required: false, note: s.baseYear ? undefined : "Set a baseline year on the project." },
    sources: { id: "sources", label: "Emission factor sources", value: s.factorSources.join("; ") || null, required: true },
    gases: { id: "gases", label: "Emissions by gas (CO2 / CH4 / N2O)", value: `${s.gasesT.co2} / ${s.gasesT.ch4} / ${s.gasesT.n2o}`, unit: "t of each gas", required: false, note: "Factors published only as CO2e totals count fully as CO2 here." },
  };
}

function scope3Rows(s: InventorySummary, requiredAll: boolean): DP[] {
  return s.scope3ByCategory.map((c) => ({
    id: `scope3_cat${c.number}`, label: `Scope 3 category ${c.number}: ${c.label.replace(/^Cat \d+: /, "")}`,
    value: c.entries ? c.tco2e : null, unit: "tCO2e", required: false,
    status: c.entries ? "ready" : requiredAll ? "review" : "optional",
    note: c.entries ? undefined : "No entries. Record data or document it as not relevant in the reporting boundary.",
  }));
}

export function buildDisclosures(s: InventorySummary): FrameworkDisclosure[] {
  const c = common(s);
  const verified = { id: "assurance", label: "Share of emissions third-party verified or assured", value: `${Math.round(s.verifiedShare * 100)}%`, required: false };
  const quality = { id: "data_quality", label: "Emissions-weighted data quality score (1 best, 5 weakest)", value: s.dataQualityScore, required: false };

  const frameworks: Array<Omit<FrameworkDisclosure, "readiness" | "datapoints"> & { dps: DP[] }> = [
    {
      key: "sb253", name: "California SB 253 (CARB)",
      scopeNote: "Scope 1 and 2 reporting under the GHG Protocol. Scope 3 reporting was enjoined by the Ninth Circuit in November 2026 and is shown here for readiness only.",
      dps: [c.period, c.boundary, c.method, c.scope1, c.scope2Location, { ...c.scope2Market, required: false }, c.sources,
        { ...c.scope3, required: false, note: "Not currently required (injunction); keep for readiness." }, verified],
    },
    {
      key: "vsme", name: "EU VSME (voluntary standard for SMEs), basic module",
      scopeNote: "Energy and greenhouse gas emissions datapoints for small and mid-size companies. Scope 3 is optional in the basic module.",
      dps: [c.period, c.scope1, c.scope2Location, { ...c.scope2Market, required: false }, c.intensityRevenue,
        { ...c.electricity, note: "Fuel energy is not converted automatically; add fuel MWh if you report total energy." },
        { ...c.scope3, required: false }, c.renewable],
    },
    {
      key: "esrs_e1", name: "CSRD / ESRS E1 (climate change)",
      scopeNote: "Gross Scope 1, 2 and 3 and total emissions (E1-6), intensity per net revenue, and energy (E1-5). Narrative items such as the transition plan are outside this checklist.",
      dps: [c.period, c.boundary, c.scope1, c.scope2Location, c.scope2Market, c.scope3, ...scope3Rows(s, true),
        c.totalLocation, c.totalMarket, c.intensityRevenue, c.electricity, c.renewable, c.baseYear, c.sources, c.gases],
    },
    {
      key: "ifrs_s2", name: "ISSB IFRS S2 (climate-related disclosures)",
      scopeNote: "Absolute gross Scope 1, 2 (location-based, with information on contractual instruments) and 3, measured with the GHG Protocol, plus the consolidation approach and measurement inputs.",
      dps: [c.period, c.boundary, c.method, c.scope1, c.scope2Location,
        { ...c.scope2Market, required: false, note: c.scope2Market.note ?? "Explain contractual instruments that inform users about market-based Scope 2." },
        c.scope3, ...scope3Rows(s, true), c.sources, quality],
    },
    {
      key: "cdp", name: "CDP climate change questionnaire",
      scopeNote: "Emissions and energy figures used in CDP's climate questions: Scope 1, both Scope 2 methods, Scope 3 by category, intensity, verification and base year.",
      dps: [c.period, c.boundary, c.scope1, c.scope2Location, c.scope2Market, ...scope3Rows(s, true), c.gases,
        c.intensityRevenue, c.electricity, c.renewable, c.baseYear, verified],
    },
  ];

  return frameworks.map(({ dps, ...f }) => {
    const datapoints = finalize(dps);
    const required = datapoints.filter((d) => d.required);
    const readyCount = required.filter((d) => d.status === "ready" || d.status === "review").length;
    return { ...f, datapoints, readiness: required.length ? round(readyCount / required.length, 2) : 1 };
  });
}

/** CSV export of one framework (or all) with datapoint, value, unit, status and notes. */
export function disclosuresToCsv(frameworks: FrameworkDisclosure[]): string {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["Framework", "Datapoint", "Value", "Unit", "Required", "Status", "Note"]];
  for (const f of frameworks) for (const d of f.datapoints) rows.push([f.name, d.label, d.value as any, d.unit ?? "", d.required ? "yes" : "no", d.status, d.note ?? ""]);
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}
