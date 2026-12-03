import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { EmissionEntry, EmissionFactor, Project } from "@shared/schema";
import { resolveAppliedFactor, savedFactorSnapshot, historicalReportFactor, describeHistoricalBasis } from "@shared/applied-factor";
import { verifyEntry, type ProjectVerificationReport } from "@shared/verification";
import { calculateWithEmissionFactor, calculateWithCustomFactor, calculateDirectCo2e, applyPercentageSplit } from "../../server/calculations";
import { buildValidationFindings } from "../../client/src/lib/validation-findings";
import { AppliedFactorDetails } from "../../client/src/components/applied-factor-details";

const project = { id: "p1", name: "Customer inventory" } as Project;
const factor = { id: "f1", activityType: "Diesel (vehicle)", co2eFactor: 2.5, co2Factor: 2.5, ch4Factor: 0, n2oFactor: 0, unit: "kgCO2e/litre", scope: 1, source: "EPA", sourceYear: "2025", country: "US", region: "North America", isLocationBased: true } as EmissionFactor;
function entry(overrides: Partial<EmissionEntry> = {}): EmissionEntry {
  const calc = calculateWithEmissionFactor(10, "US gallons", factor);
  return { id: "e1", projectId: "p1", scope: 1, scopeCategory: "mobile_combustion", description: "Diesel use", activityData: 10, activityUnit: "US gallons", emissionFactorId: "f1", customEmissionFactor: null, customFactorSource: null, totalCo2e: calc.co2e_kg, calculationMethod: calc.calcMethod, dataQuality: "measured", evidenceReference: "Invoice", verificationStatus: "unverified", ...overrides } as EmissionEntry;
}
function report(records: EmissionEntry[]): ProjectVerificationReport {
  return { entries: records.map(e => verifyEntry(e, { factor, evidenceCount: 1 })), summary: {} } as ProjectVerificationReport;
}
function findings(records: EmissionEntry[], options: Partial<Parameters<typeof buildValidationFindings>[0]> = {}) {
  return buildValidationFindings({ projects: [project], entries: records, factors: [factor], factorState: "success", reports: new Map([["p1", report(records)]]), ...options });
}

describe("structured immutable historical snapshots", () => {
  function recorded(f: EmissionFactor = factor) {
    const calc = applyPercentageSplit(calculateWithEmissionFactor(10, "US gallons", f), 50);
    return entry({ factorSnapshot: JSON.parse(JSON.stringify(calc.factorSnapshot)), calculationMethod: null,
      percentageSplit: 50, totalCo2e: calc.co2e_kg });
  }
  it("retains the complete original library record and content version independently of mutation", () => {
    const original = { ...factor, isCustom: true, methodology: "Supplier method", gwpSource: "AR6", organizationId: "org" };
    const calc = calculateWithEmissionFactor(10, "US gallons", original);
    const s = calc.factorSnapshot!;
    expect(s).toMatchObject({ schemaVersion: 1, kind: "custom-library", factorId: "f1", name: factor.activityType,
      value: 2.5, unit: factor.unit, source: "EPA", year: "2025", country: "US", region: "North America",
      approach: "Location-based", gwp: "AR6", methodology: "Supplier method" });
    expect(s.factorVersion).toMatch(/^sha256:[a-f0-9]{64}$/);
    original.co2eFactor = 99;
    original.country = "GB";
    expect(s.factor!.co2eFactor).toBe(2.5);
    expect(s.country).toBe("US");
    expect(calculateWithEmissionFactor(10, "US gallons", original).factorSnapshot!.factorVersion).not.toBe(s.factorVersion);
  });
  it("does not depend on calculation text, changed library values, geography, or lookup availability", () => {
    const e = recorded();
    const changed = { ...factor, co2eFactor: 99, unit: "kgCO2e/kg", country: "GB", source: "Changed", isMarketBased: true };
    for (const state of ["success", "error", "loading"] as const) {
      const a = resolveAppliedFactor(e, changed, state);
      expect(a).toMatchObject({ basis: "snapshot", state: "ready", geography: "US / North America", source: "EPA", year: "2025" });
      expect(a.expectedKg).toBeCloseTo(e.totalCo2e!);
    }
    expect(verifyEntry(e, { factor: changed }).checks.find(c => c.id === "calculation")!.status).toBe("pass");
  });
  it("replays the saved conversion multiplier and allocation", () => {
    const e = recorded();
    expect(e.factorSnapshot!.conversion).toMatchObject({ inputQuantity: 10, inputUnit: "US gallons",
      factorQuantity: 37.85411784, multiplier: 3.785411784, factorUnit: "litre" });
    expect(e.factorSnapshot!.allocation).toBe(0.5);
    const a = resolveAppliedFactor(e);
    expect(a.expectedKg).toBeCloseTo(10 * 3.785411784 * 2.5 * 0.5);
    expect(verifyEntry({ ...e, activityUnit: "kg" }).checks.find(c => c.id === "calculation")!.status).toBe("fail");
    expect(verifyEntry({ ...e, totalCo2e: 999 }).checks.find(c => c.id === "calculation")!.status).toBe("fail");
  });
  it("keeps historical Scope 2 suitability and reporting method when catalog tags change", () => {
    const e = { ...recorded({ ...factor, scope: 2, isMarketBased: true, isLocationBased: false }), scope: 2 };
    expect(verifyEntry(e, { factor: { ...factor, scope: 3 } }).checks.find(c => c.id === "factor")!.status).toBe("pass");
    expect(historicalReportFactor(e, factor).isMarketBased).toBe(true);
  });
  it.each(["Inline supplier", "Headwaters guided estimate"])("retains %s provenance without a library ID", source => {
    const calc = calculateWithCustomFactor(100, "kWh", 0, source);
    const e = entry({ emissionFactorId: null, activityData: 100, activityUnit: "kWh",
      factorSnapshot: calc.factorSnapshot!, calculationMethod: null, totalCo2e: 0 });
    expect(calc.factorSnapshot!.kind).toBe(source.startsWith("Headwaters") ? "guided" : "inline");
    expect(calc.factorSnapshot!.factorId).toBeNull();
    expect(resolveAppliedFactor(e).expectedKg).toBe(0);
    expect(verifyEntry(e).checks.find(c => c.id === "calculation")!.status).toBe("pass");
  });
  it("reproduces direct totals, tonne conversion and allocation without parsing text", () => {
    const calc = applyPercentageSplit(calculateDirectCo2e(2, "tCO2e", "Supplier"), 25);
    const e = entry({ factorSnapshot: calc.factorSnapshot!, calculationMethod: null, totalCo2e: 500 });
    expect(resolveAppliedFactor(e)).toMatchObject({ kind: "direct", expectedKg: 500, value: 2 });
    expect(verifyEntry(e).checks.find(c => c.id === "calculation")!.status).toBe("pass");
    expect(verifyEntry({ ...e, totalCo2e: 2 }).checks.find(c => c.id === "calculation")!.status).toBe("fail");
  });
  it("uses snapshot details in report projections and readable provenance", () => {
    const e = recorded();
    const changed = { ...factor, source: "Changed", country: "GB", co2eFactor: 999 };
    expect(historicalReportFactor(e, changed)).toMatchObject({ source: "EPA", co2eFactor: 2.5, country: "US" });
    const text = describeHistoricalBasis(e, changed);
    for (const value of ["EPA", "2025", "US / North America", "sha256:", "3.785411784", "50%", "AR5"]) expect(text).toContain(value);
    expect(text).not.toContain("Changed");
  });
  it("does not manufacture a historical snapshot or fail legacy math using today's library", () => {
    const e = entry({ calculationMethod: null, totalCo2e: 123 });
    expect(verifyEntry(e, { factor }).checks.find(c => c.id === "calculation")!.status).toBe("warn");
    expect(e.factorSnapshot).toBeUndefined();
    expect(e.totalCo2e).toBe(123);
    expect(historicalReportFactor(e, factor).source).toContain("historical source unproven");
  });
  it("renders recorded custom-library status, GWP and original version without a library lookup", () => {
    const e = recorded({ ...factor, isCustom: true, gwpSource: "AR6" });
    const html = renderToStaticMarkup(createElement(AppliedFactorDetails, { entry: e }));
    for (const text of ["Custom library factor", "AR6", "sha256:", "US / North America"]) expect(html).toContain(text);
  });
});

describe("saved applied-factor provenance", () => {
  it("reads factor names with parentheses, source/year and method from the saved calculation", () => {
    const saved = savedFactorSnapshot(entry().calculationMethod)!;
    expect(saved.name).toBe("Diesel (vehicle)");
    expect(saved.value).toBe(2.5);
    expect(saved.unit).toBe("kgCO2e/litre");
    expect(saved.source).toBe("EPA 2025");
    expect(saved.year).toBe("2025");
    expect(saved.approach).toBe("Location-based");
  });
  it("uses saved values rather than a newer library value or changed unit", () => {
    const e = entry();
    const changed = { ...factor, co2eFactor: 99, unit: "kgCO2e/kg", source: "New source" };
    const resolved = resolveAppliedFactor(e, changed);
    expect(resolved.value).toBe(2.5);
    expect(resolved.unit).toBe("kgCO2e/litre");
    expect(resolved.source).toBe("EPA 2025");
    expect(resolved.notice).toContain("current library value/unit differs");
    expect(resolved.expectedKg).toBeCloseTo(e.totalCo2e!);
    expect(verifyEntry(e, { factor: changed }).checks.find(c => c.id === "calculation")!.status).toBe("pass");
  });
  it.each(["loading", "error", "success"] as const)("retains a saved catalog snapshot when the library is %s", state => {
    const applied = resolveAppliedFactor(entry(), undefined, state);
    expect(applied.state).toBe("ready");
    expect(applied.value).toBe(2.5);
    expect(applied.expectedKg).toBeGreaterThan(90);
  });
  it("labels current linked factors as unproven historical values when no snapshot exists", () => {
    const applied = resolveAppliedFactor(entry({ calculationMethod: null }), factor);
    expect(applied.basis).toBe("linked-library");
    expect(applied.notice).toContain("cannot prove what was used originally");
  });
  it.each(["loading", "error"] as const)("does not turn a %s request into a missing-factor finding", state => {
    const e = entry({ calculationMethod: null });
    const result = findings([e], { factors: undefined, factorState: state, reports: new Map() });
    expect(result.filter(f => f.id.startsWith("factor-"))).toEqual([]);
    expect(result.filter(f => f.group === "error")).toEqual([]);
  });
  it("identifies an unavailable original factor only after a successful lookup", () => {
    const e = entry({ calculationMethod: null });
    expect(findings([e], { factors: [], reports: new Map() }).find(f => f.id === "factor-e1")!.group).toBe("review");
  });
  it("identifies guided estimates without requiring a catalog ID", () => {
    const calc = calculateWithCustomFactor(100, "kWh", 0.4, "Headwaters guided estimate");
    const applied = resolveAppliedFactor(entry({ emissionFactorId: null, customEmissionFactor: 0.4, customFactorSource: "Headwaters guided estimate", activityData: 100, activityUnit: "kWh", calculationMethod: calc.calcMethod }), undefined, "error");
    expect(applied.kind).toBe("guided");
    expect(applied.value).toBe(0.4);
    expect(applied.expectedKg).toBe(40);
  });
  it("supports a stored inline factor, including a documented zero factor", () => {
    const applied = resolveAppliedFactor(entry({ emissionFactorId: null, calculationMethod: null, customEmissionFactor: 0 }), undefined);
    expect(applied.kind).toBe("custom");
    expect(applied.state).toBe("ready");
    expect(applied.expectedKg).toBe(0);
  });
  it("shows direct pre-calculated emissions instead of interpreting the activity placeholder", () => {
    const calc = applyPercentageSplit(calculateDirectCo2e(2, "tCO2e", "Supplier report"), 50);
    const applied = resolveAppliedFactor(entry({ activityData: 1, activityUnit: "tCO2e", emissionFactorId: null, calculationMethod: calc.calcMethod, percentageSplit: 50, totalCo2e: 1000 }));
    expect(applied.kind).toBe("direct");
    expect(applied.value).toBe(2);
    expect(applied.expectedKg).toBe(1000);
    expect(applied.source).toBe("Supplier report");
  });
  it("retains scientific notation and rejects malformed factor snapshots", () => {
    expect(savedFactorSnapshot("EF: 1.2e-3 kgCO2e/kWh (Grid)")?.value).toBe(0.0012);
    expect(savedFactorSnapshot("EF: not-a-number")).toBeNull();
    expect(savedFactorSnapshot("EF: 1e999 kgCO2e/kg (Invalid)")).toBeNull();
  });
});

describe("errors, uncertainty and inventory coverage are distinct", () => {
  it("does not present an empty project as three failures or a verified inventory", () => {
    expect(findings([])).toEqual([]);
  });
  it("keeps incomplete scope coverage neutral, not failed math or mandatory applicability", () => {
    const result = findings([entry()]);
    const coverage = result.filter(f => f.group === "coverage");
    expect(coverage).toHaveLength(2);
    expect(coverage.every(f => f.reason.includes("not relevant") && f.action.includes("exclusion"))).toBe(true);
    expect(result.some(f => f.group === "error")).toBe(false);
  });
  it("does not mark estimates as errors", () => {
    const result = findings([entry({ dataQuality: "estimated" })]);
    expect(result.filter(f => f.group === "error")).toHaveLength(0);
    expect(result.find(f => f.id === "estimates-p1")!.group).toBe("info");
  });
  it("no longer raises a per-entry manual sign-off finding", () => {
    const result = findings([entry({ verificationStatus: "unverified" })]);
    expect(result.find(f => f.id === "manual-p1")).toBeUndefined();
  });
  it("retains a genuine saved calculation error", () => {
    const result = findings([entry({ totalCo2e: 99999 })]);
    expect(result.find(f => f.id === "calculation-e1")!.group).toBe("error");
  });
  it("does not assert a historical error based only on the current linked library value", () => {
    const result = findings([entry({ calculationMethod: null, totalCo2e: 99999 })]);
    expect(result.find(f => f.id === "calculation-e1")!.group).toBe("review");
  });
  it("flags missing actual values, but treats intentional zero/negative values as review questions", () => {
    expect(findings([entry({ totalCo2e: null })]).some(f => f.id === "invalid-e1" && f.group === "error")).toBe(true);
    expect(findings([entry({ activityData: 0, totalCo2e: 0 })]).find(f => f.id === "zero-e1")!.group).toBe("review");
    expect(findings([entry({ totalCo2e: -1 })]).find(f => f.id === "negative-e1")!.group).toBe("review");
  });
  it("flags identical records as potential duplicates, not merely matching descriptions", () => {
    expect(findings([entry(), entry({ id: "e2", activityData: 20, totalCo2e: 189.2705892 })]).some(f => f.id.startsWith("duplicates-"))).toBe(false);
    const duplicate = findings([entry(), entry({ id: "e2" })]).find(f => f.id.startsWith("duplicates-"))!;
    expect(duplicate.group).toBe("review");
    expect(duplicate.entryIds).toEqual(["e1", "e2"]);
    expect(duplicate.reason).toContain("legitimately");
  });
  it("uses the server's evidence result rather than falsely ignoring attached documents", () => {
    const e = entry({ evidenceReference: null });
    expect(findings([e]).some(f => f.id === "evidence-p1")).toBe(false);
    const r = report([e]);
    r.entries[0].checks.find(c => c.id === "evidence")!.status = "warn";
    expect(findings([e], { reports: new Map([["p1", r]]) }).find(f => f.id === "evidence-p1")!.group).toBe("info");
  });
  it("explains outliers as context to confirm, not automatically incorrect data", () => {
    const r = report([entry()]);
    r.entries[0].checks.find(c => c.id === "plausibility")!.status = "warn";
    const outlier = findings([entry()], { reports: new Map([["p1", r]]) }).find(f => f.id === "outlier-e1")!;
    expect(outlier.group).toBe("review");
    expect(outlier.reason).toContain("longer period");
  });
  it("limits findings to the selected projects", () => {
    expect(findings([entry()], { projects: [{ id: "p2", name: "Other" } as Project] })).toEqual([]);
  });
});

describe("entry-level factor explanation rendering", () => {
  it("renders saved activity, converted quantity, factor source and result", () => {
    const html = renderToStaticMarkup(createElement(AppliedFactorDetails, { entry: entry(), factor }));
    for (const text of ["Diesel (vehicle)", "US gallons", "litre", "EPA 2025", "Geography", "37.85411784", "Data quality", "Original saved calculation record"]) expect(html).toContain(text);
  });
  it("explains that direct totals do not use a multiplication factor", () => {
    const calc = calculateDirectCo2e(2, "tCO2e", "Supplier");
    const html = renderToStaticMarkup(createElement(AppliedFactorDetails, { entry: entry({ calculationMethod: calc.calcMethod }) }));
    expect(html).toContain("Pre-calculated emissions");
    expect(html).toContain("No new factor was applied");
  });
  it("renders damaged values without crashing or calling them zero", () => {
    const html = renderToStaticMarkup(createElement(AppliedFactorDetails, { entry: entry({ activityData: null as any, totalCo2e: null, calculationMethod: null }) }));
    expect(html).toContain("Not recorded");
    expect(html).toContain("Emissions total not recorded");
  });
});
