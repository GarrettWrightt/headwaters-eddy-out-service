import { describe, it, expect } from "vitest";
import { scoreEntry, scoreInventory } from "../../shared/data-quality";
import type { EmissionEntry, EmissionFactor } from "../../shared/schema";

const factor = (over: Partial<EmissionFactor>): EmissionFactor => ({
  id: "f", category: "Purchased Electricity", subcategory: null, scope: 2, scopeCategory: "purchased_electricity",
  activityType: "Grid", unit: "kgCO2e/kWh", co2Factor: 0.3, ch4Factor: 0, n2oFactor: 0, co2eFactor: 0.3,
  region: "United States", country: "US", regionCode: "US", source: "Hub", sourceYear: "2026", methodology: null,
  isMarketBased: false, isLocationBased: true, gwpSource: "AR6", notes: null, organizationId: null, isCustom: false,
  libraryId: null, libraryVersion: null, gasCoverage: "all", sourceLicense: null, sourceUrl: null, sourceFile: null,
  sourceFileSha256: null, sourceLocation: null, dataYear: null, isActive: true, ...over,
});
const entry = (over: Partial<EmissionEntry>): EmissionEntry => ({
  id: "e", projectId: "p", scope: 2, scopeCategory: "purchased_electricity", description: "Electricity",
  activityData: 1000, activityUnit: "kWh", emissionFactorId: "f", customEmissionFactor: null, customFactorSource: null,
  co2Emissions: null, ch4Emissions: null, n2oEmissions: null, totalCo2e: 1000, percentageSplit: null, splitNotes: null,
  cost: null, costCurrency: "USD", dataQuality: "measured", evidenceReference: null, notes: null, calculationMethod: null,
  factorSnapshot: null, verificationStatus: "unverified", verifiedBy: null, verifiedAt: null, methodologyReference: null,
  gwpSource: "AR6", uncertaintyPct: null, createdAt: null, updatedAt: null, ...over,
});
const US_MT = { country: "US", stateProvince: "MT" };

describe("entry data quality", () => {
  it("scores measured activity with a location-matched factor as 1", () => {
    const q = scoreEntry(entry({}), US_MT, factor({ regionCode: "US-eGRID-NWPP" }));
    expect(q.score).toBe(1);
    expect(q.factorFit).toBe("specific");
    expect(q.improvement).toBeNull();
  });

  it("treats a factor from another country as a proxy and suggests a local one", () => {
    const q = scoreEntry(entry({}), US_MT, factor({ country: "GB", regionCode: "GB", region: "United Kingdom" }));
    expect(q.score).toBe(2);
    expect(q.factorFit).toBe("proxy");
    expect(q.improvement).toMatch(/project's location/);
  });

  it("scores spend-based entries 4 (5 when the spend itself is estimated)", () => {
    const spendFactor = factor({ unit: "kgCO2e/USD", scopeCategory: "cat1_purchased_goods" });
    expect(scoreEntry(entry({ activityUnit: "USD", scope: 3 }), US_MT, spendFactor).score).toBe(4);
    const est = scoreEntry(entry({ activityUnit: "USD", dataQuality: "estimated", scope: 3 }), US_MT, spendFactor);
    expect(est.score).toBe(5);
    expect(est.improvement).toMatch(/supplier/);
  });

  it("separates sourced and unsourced custom factors", () => {
    const sourced = scoreEntry(entry({ emissionFactorId: null, customEmissionFactor: 0.2, customFactorSource: "Supplier EPD 2026" }), US_MT, null);
    expect(sourced.score).toBe(1);
    const unsourced = scoreEntry(entry({ emissionFactorId: null, customEmissionFactor: 0.2, dataQuality: "calculated" }), US_MT, null);
    expect(unsourced.score).toBe(5);
  });

  it("rates pre-calculated totals by whether evidence is attached", () => {
    const direct = entry({ emissionFactorId: null, factorSnapshot: { kind: "direct" } as any });
    expect(scoreEntry(direct, US_MT, null).score).toBe(4);
    expect(scoreEntry({ ...direct, evidenceReference: "Supplier letter 2026" }, US_MT, null).score).toBe(3);
  });

  it("flags missing project location instead of assuming a fit", () => {
    const q = scoreEntry(entry({}), {}, factor({}));
    expect(q.factorFit).toBe("proxy");
    expect(q.improvement).toMatch(/Set the project location/);
  });
});

describe("inventory data quality", () => {
  it("weights by emissions and ranks the biggest weak entries first", () => {
    const f = factor({ regionCode: "US-eGRID-NWPP" });
    const spend = factor({ id: "s", unit: "kgCO2e/USD", scopeCategory: "cat1_purchased_goods" });
    const entries = [
      entry({ id: "a", totalCo2e: 9000 }),                                                      // score 1, 9 t
      entry({ id: "b", totalCo2e: 1000, scope: 3, activityUnit: "USD", emissionFactorId: "s", description: "Office supplies" }), // score 4, 1 t
      entry({ id: "c", totalCo2e: 30000, scope: 3, activityUnit: "USD", emissionFactorId: "s", dataQuality: "estimated", description: "Raw materials" }), // score 5, 30 t
    ];
    const inv = scoreInventory(entries, US_MT, new Map([["f", f], ["s", spend]]));
    expect(inv.score).toBeCloseTo((1 * 9 + 4 * 1 + 5 * 30) / 40, 1);
    expect(inv.grade).toBe("Weak");
    expect(inv.priorities.map((p) => p.entryId)).toEqual(["c", "b"]);
    expect(inv.priorities[0].shareOfTotal).toBeCloseTo(0.75, 2);
    expect(inv.byScope[2]).toBe(1);
    expect(inv.distribution[5]).toEqual({ entries: 1, tco2e: 30 });
  });

  it("reports no score for an empty inventory", () => {
    expect(scoreInventory([], US_MT)).toMatchObject({ score: null, grade: "Not enough data", priorities: [] });
  });
});
