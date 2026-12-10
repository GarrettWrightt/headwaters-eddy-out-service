import { describe, it, expect } from "vitest";
import {
  verifyEntry,
  runProjectVerification,
  type EntryVerificationContext,
} from "@shared/verification";
import type { EmissionEntry, EmissionFactor } from "@shared/schema";

function makeEntry(overrides: Partial<EmissionEntry> = {}): EmissionEntry {
  return {
    id: "e1",
    projectId: "p1",
    scope: 1,
    scopeCategory: "stationary_combustion",
    description: "Natural gas boiler",
    activityData: 100,
    activityUnit: "kWh",
    emissionFactorId: "f1",
    customEmissionFactor: null,
    customFactorSource: null,
    co2Emissions: null,
    ch4Emissions: null,
    n2oEmissions: null,
    totalCo2e: 200,
    percentageSplit: null,
    splitNotes: null,
    cost: null,
    costCurrency: "USD",
    dataQuality: "measured",
    evidenceReference: null,
    notes: null,
    calculationMethod: "Activity: 100 kWh | EF: 2 kgCO2e/kWh (Natural gas boiler) | Source: DEFRA 2025",
    verificationStatus: "unverified",
    verifiedBy: null,
    verifiedAt: null,
    methodologyReference: null,
    gwpSource: "AR5",
    uncertaintyPct: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as EmissionEntry;
}

function makeFactor(overrides: Partial<EmissionFactor> = {}): EmissionFactor {
  return {
    id: "f1",
    category: "Fuels",
    subcategory: null,
    scope: 1,
    scopeCategory: "stationary_combustion",
    activityType: "Natural gas",
    unit: "kWh",
    co2Factor: 2,
    ch4Factor: 0,
    n2oFactor: 0,
    co2eFactor: 2,
    region: "Global",
    country: null,
    source: "DEFRA",
    sourceYear: "2025",
    methodology: null,
    isMarketBased: false,
    isLocationBased: true,
    gwpSource: "AR5",
    notes: null,
    organizationId: null,
    isCustom: false,
    ...overrides,
  } as EmissionFactor;
}

const cleanCtx = (): EntryVerificationContext => ({
  factor: makeFactor(),
  evidenceCount: 1,
});

describe("verifyEntry — completeness", () => {
  it("fails when activity data is missing or zero", () => {
    const res = verifyEntry(makeEntry({ activityData: 0 }), cleanCtx());
    const c = res.checks.find((x) => x.id === "completeness")!;
    expect(c.status).toBe("fail");
  });

  it("fails when no factor of any kind is present", () => {
    const res = verifyEntry(
      makeEntry({ emissionFactorId: null, customEmissionFactor: null, calculationMethod: null }),
      { evidenceCount: 1 },
    );
    const c = res.checks.find((x) => x.id === "completeness")!;
    expect(c.status).toBe("fail");
  });

  it("passes a complete record", () => {
    const res = verifyEntry(makeEntry(), cleanCtx());
    const c = res.checks.find((x) => x.id === "completeness")!;
    expect(c.status).toBe("pass");
  });
});

describe("verifyEntry — calculation integrity", () => {
  it("passes when stored total matches activity × factor", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 200 }), cleanCtx());
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("pass");
  });

  it("fails when stored total diverges from recalculation", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 999 }), cleanCtx());
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("fail");
  });

  it("honours a percentage split", () => {
    const res = verifyEntry(
      makeEntry({ totalCo2e: 100, percentageSplit: 50 }),
      cleanCtx(),
    );
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("pass");
  });

  it("respects custom factors over the library factor", () => {
    const res = verifyEntry(
      makeEntry({ emissionFactorId: null, customEmissionFactor: 5, totalCo2e: 500, calculationMethod: null }),
      { evidenceCount: 1 },
    );
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("pass");
  });

  it("skips recomputation for direct entries", () => {
    const res = verifyEntry(
      makeEntry({ calculationMethod: "Direct entry: 200 kgCO2e", totalCo2e: 200 }),
      cleanCtx(),
    );
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("pass");
  });

  it("fails when no total is stored", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: null }), cleanCtx());
    const c = res.checks.find((x) => x.id === "calculation")!;
    expect(c.status).toBe("fail");
  });
});

describe("verifyEntry — supporting evidence", () => {
  it("passes with an attached document", () => {
    const res = verifyEntry(makeEntry(), { factor: makeFactor(), evidenceCount: 2 });
    expect(res.checks.find((x) => x.id === "evidence")!.status).toBe("pass");
  });

  it("passes with a written evidence reference", () => {
    const res = verifyEntry(
      makeEntry({ evidenceReference: "Invoice #123" }),
      { factor: makeFactor(), evidenceCount: 0 },
    );
    expect(res.checks.find((x) => x.id === "evidence")!.status).toBe("pass");
  });

  it("warns when there is no evidence at all", () => {
    const res = verifyEntry(makeEntry(), { factor: makeFactor(), evidenceCount: 0 });
    expect(res.checks.find((x) => x.id === "evidence")!.status).toBe("warn");
  });
});

describe("verifyEntry — data provenance", () => {
  it("passes for measured data", () => {
    expect(
      verifyEntry(makeEntry({ dataQuality: "measured" }), cleanCtx()).checks.find(
        (x) => x.id === "provenance",
      )!.status,
    ).toBe("pass");
  });

  it("warns for estimated data", () => {
    expect(
      verifyEntry(makeEntry({ dataQuality: "estimated" }), cleanCtx()).checks.find(
        (x) => x.id === "provenance",
      )!.status,
    ).toBe("warn");
  });
});

describe("verifyEntry — plausibility", () => {
  // Range-checking only applies to system-derived values with no external
  // source behind them, so these fixtures are factor-based with no attached doc.
  const derivedNoEvidence = (): EntryVerificationContext => ({ factor: makeFactor(), evidenceCount: 0 });

  it("warns on a high outlier when the value is system-derived with no attached evidence", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 2000 }), {
      ...derivedNoEvidence(),
      categoryMedianCo2e: 100,
      categorySampleSize: 6,
    });
    expect(res.checks.find((x) => x.id === "plausibility")!.status).toBe("warn");
  });

  it("passes when within a normal range", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 120 }), {
      ...derivedNoEvidence(),
      categoryMedianCo2e: 100,
      categorySampleSize: 6,
    });
    expect(res.checks.find((x) => x.id === "plausibility")!.status).toBe("pass");
  });

  it("skips (passes) when there are too few comparable entries", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 9999 }), {
      ...derivedNoEvidence(),
      categoryMedianCo2e: 100,
      categorySampleSize: 2,
    });
    expect(res.checks.find((x) => x.id === "plausibility")!.status).toBe("pass");
  });

  it("does not flag a number the user entered directly, even if it is an outlier", () => {
    const res = verifyEntry(
      makeEntry({ totalCo2e: 2000, calculationMethod: "Direct entry: 2000 kgCO2e" }),
      { ...derivedNoEvidence(), categoryMedianCo2e: 100, categorySampleSize: 6 },
    );
    expect(res.checks.find((x) => x.id === "plausibility")!.status).toBe("pass");
  });

  it("does not flag an outlier that is backed by an attached source document", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 2000 }), {
      factor: makeFactor(),
      evidenceCount: 1,
      categoryMedianCo2e: 100,
      categorySampleSize: 6,
    });
    expect(res.checks.find((x) => x.id === "plausibility")!.status).toBe("pass");
  });
});

describe("verifyEntry — factor suitability across scopes", () => {
  it("passes a scope-aligned library factor", () => {
    const res = verifyEntry(makeEntry({ scope: 1 }), { factor: makeFactor({ scope: 1 }), evidenceCount: 1 });
    expect(res.checks.find((x) => x.id === "factor")!.status).toBe("pass");
  });

  it("warns when the factor scope does not match the entry scope", () => {
    const res = verifyEntry(makeEntry({ scope: 1 }), { factor: makeFactor({ scope: 3 }), evidenceCount: 1 });
    expect(res.checks.find((x) => x.id === "factor")!.status).toBe("warn");
  });

  it("warns when a Scope 2 factor lacks a location/market tag", () => {
    const res = verifyEntry(
      makeEntry({ scope: 2, scopeCategory: "purchased_electricity" }),
      { factor: makeFactor({ scope: 2, isMarketBased: false, isLocationBased: false }), evidenceCount: 1 },
    );
    expect(res.checks.find((x) => x.id === "factor")!.status).toBe("warn");
  });

  it("passes a properly tagged Scope 2 factor", () => {
    const res = verifyEntry(
      makeEntry({ scope: 2, scopeCategory: "purchased_electricity" }),
      { factor: makeFactor({ scope: 2, isLocationBased: true }), evidenceCount: 1 },
    );
    expect(res.checks.find((x) => x.id === "factor")!.status).toBe("pass");
  });
});

describe("verifyEntry — overall status", () => {
  it("is 'verified' when every check passes", () => {
    expect(verifyEntry(makeEntry(), cleanCtx()).status).toBe("verified");
  });

  it("is 'review' when there is a warning but no failure", () => {
    const res = verifyEntry(makeEntry({ dataQuality: "estimated" }), cleanCtx());
    expect(res.status).toBe("review");
  });

  it("is 'failed' when any check fails", () => {
    const res = verifyEntry(makeEntry({ totalCo2e: 99999 }), cleanCtx());
    expect(res.status).toBe("failed");
  });
});

describe("runProjectVerification", () => {
  it("summarises results per scope", () => {
    const entries = [
      makeEntry({ id: "a", scope: 1, totalCo2e: 200 }),
      makeEntry({ id: "b", scope: 2, scopeCategory: "purchased_electricity", totalCo2e: 200 }),
      makeEntry({ id: "c", scope: 3, scopeCategory: "cat6_business_travel", totalCo2e: 99999 }),
    ];
    const factors = [makeFactor()];
    const report = runProjectVerification(entries, factors, { a: 1, b: 1, c: 1 });

    expect(report.summary.total).toBe(3);
    expect(report.summary.byScope).toHaveLength(3);
    const s1 = report.summary.byScope.find((s) => s.scope === 1)!;
    expect(s1.total).toBe(1);
    expect(s1.verified).toBe(1);
    const s3 = report.summary.byScope.find((s) => s.scope === 3)!;
    expect(s3.failed).toBe(1);
    expect(report.summary.score).toBeGreaterThanOrEqual(0);
    expect(report.summary.score).toBeLessThanOrEqual(100);
  });

  it("computes a 100% score for an empty project", () => {
    const report = runProjectVerification([], []);
    expect(report.summary.total).toBe(0);
    expect(report.summary.score).toBe(100);
  });
});
