import { describe, it, expect } from "vitest";
import { scope2, summarizeInventory, buildDisclosures, disclosuresToCsv } from "../../shared/disclosure";
import type { EmissionEntry, Project, Scope2Instrument } from "../../shared/schema";

const allPass = { conveysAttributes: true, uniqueClaim: true, retiredForReporter: true, vintageMatches: true, sameMarket: true };
const entry = (over: Partial<EmissionEntry>): EmissionEntry => ({
  id: Math.random().toString(36), projectId: "p", scope: 2, scopeCategory: "purchased_electricity", description: "Grid",
  activityData: 100000, activityUnit: "kWh", emissionFactorId: "f", customEmissionFactor: null, customFactorSource: null,
  co2Emissions: 40000, ch4Emissions: 2, n2oEmissions: 1, totalCo2e: 40000, percentageSplit: null, splitNotes: null, cost: null,
  costCurrency: "USD", dataQuality: "measured", evidenceReference: null, notes: null, calculationMethod: null, factorSnapshot: null,
  verificationStatus: "unverified", verifiedBy: null, verifiedAt: null, methodologyReference: null, gwpSource: "AR6",
  uncertaintyPct: null, createdAt: null, updatedAt: null, ...over,
});
const instrument = (over: Partial<Scope2Instrument>): Scope2Instrument => ({
  id: Math.random().toString(36), projectId: "p", type: "unbundled_certificate", description: "RECs", mwh: 40,
  emissionFactor: 0, market: "US", vintage: "2026", certificateReference: null, quality: allPass, createdAt: null, ...over,
});
const project = (over: Partial<Project> = {}): Project => ({
  id: "p", organizationId: "o", clientId: "c", name: "FY2026", reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31",
  baselineYear: "2024", methodology: null, status: "active", notes: null, projectType: null, reportTitle: null, preparerName: null,
  country: "US", stateProvince: "MT", gridSubregion: null, revenue: 5_000_000, revenueCurrency: "USD", employeeCount: 25,
  floorArea: 1000, floorAreaUnit: "m2", consolidationApproach: "operational_control", inventoryBoundary: {}, createdAt: null, ...over,
} as Project);

describe("market-based Scope 2", () => {
  it("applies qualifying certificates first and the location average to the rest", () => {
    // 100 MWh at 0.4 kg/kWh = 40 t location-based; 40 MWh covered by zero-emission RECs.
    const r = scope2([entry({})], [instrument({})]);
    expect(r.locationT).toBe(40);
    expect(r.electricityMwh).toBe(100);
    expect(r.coveredMwh).toBe(40);
    expect(r.marketT).toBeCloseTo(24, 3); // 60 MWh x 0.4
    expect(r.renewableMwh).toBe(40);
    expect(r.residualProxyUsed).toBe(true);
  });

  it("ignores instruments that fail a quality criterion and says which", () => {
    const r = scope2([entry({})], [instrument({ quality: { ...allPass, retiredForReporter: false } })]);
    expect(r.marketT).toBe(40);
    expect(r.instruments[0].qualifies).toBe(false);
    expect(r.instruments[0].failedCriteria[0]).toMatch(/retired/i);
  });

  it("caps coverage at consumption and uses supplier-specific rates", () => {
    const over = scope2([entry({})], [instrument({ mwh: 250 })]);
    expect(over.coveredMwh).toBe(100);
    expect(over.marketT).toBe(0);
    expect(over.residualProxyUsed).toBe(false);
    expect(over.notes.join(" ")).toMatch(/exceed/);
    const supplier = scope2([entry({})], [instrument({ type: "supplier_specific", mwh: 100, emissionFactor: 0.1 })]);
    expect(supplier.marketT).toBeCloseTo(10, 3);
    expect(supplier.renewableMwh).toBe(0);
  });

  it("converts MWh entries and keeps heat/steam at the location value", () => {
    const r = scope2([entry({ activityData: 50, activityUnit: "MWh", totalCo2e: 20000 }), entry({ scopeCategory: "purchased_heat_steam", activityUnit: "MMBtu", totalCo2e: 5000 })], []);
    expect(r.electricityMwh).toBe(50);
    expect(r.locationT).toBe(25);
    expect(r.marketT).toBe(25);
  });
});

describe("disclosure mapping", () => {
  const snap = { source: "Cornerstone Emission Factors Hub", year: "2026" } as any;
  const entries = [
    entry({ factorSnapshot: snap, scope: 1, scopeCategory: "stationary_combustion", activityUnit: "therms", totalCo2e: 10000, co2Emissions: 9900 }),
    entry({ factorSnapshot: snap }),
    entry({ factorSnapshot: snap, scope: 3, scopeCategory: "cat1_purchased_goods", activityUnit: "USD", totalCo2e: 50000, co2Emissions: 50000, verificationStatus: "assured" }),
  ];

  it("summarizes scopes, totals, intensity and verification share", () => {
    const s = summarizeInventory(project(), entries, [instrument({})], { score: 2.4 }, "Montana, United States");
    expect(s.scope1T).toBe(10);
    expect(s.scope3T).toBe(50);
    expect(s.totalLocationT).toBe(100);
    expect(s.totalMarketT).toBeCloseTo(84, 3);
    expect(s.intensity.perRevenue).toEqual({ location: 20, market: 16.8, unit: "tCO2e per million USD" });
    expect(s.intensity.perEmployee?.location).toBe(4);
    expect(s.scope3ByCategory.find((c) => c.number === 1)?.tco2e).toBe(50);
    expect(s.verifiedShare).toBe(0.5);
  });

  it("marks missing inputs per framework and computes readiness", () => {
    const s = summarizeInventory(project({ revenue: null, consolidationApproach: null }), entries, [], null);
    const fw = buildDisclosures(s);
    expect(fw.map((f) => f.key)).toEqual(["sb253", "vsme", "esrs_e1", "ifrs_s2", "cdp"]);
    const esrs = fw.find((f) => f.key === "esrs_e1")!;
    expect(esrs.datapoints.find((d) => d.id === "intensity_revenue")?.status).toBe("missing");
    expect(esrs.datapoints.find((d) => d.id === "boundary")?.status).toBe("missing");
    expect(esrs.readiness).toBeLessThan(1);
    const sb = fw.find((f) => f.key === "sb253")!;
    expect(sb.datapoints.find((d) => d.id === "scope3")?.required).toBe(false);
    const full = buildDisclosures(summarizeInventory(project(), entries, [], null)).find((f) => f.key === "sb253")!;
    expect(full.readiness).toBe(1);
  });

  it("exports CSV with escaping", () => {
    const csv = disclosuresToCsv(buildDisclosures(summarizeInventory(project(), entries, [], null)).slice(0, 1));
    expect(csv.split("\n")[0]).toBe("Framework,Datapoint,Value,Unit,Required,Status,Note");
    expect(csv).toContain('"Organisational boundary (consolidation approach)"'.slice(1, -1));
  });
});
