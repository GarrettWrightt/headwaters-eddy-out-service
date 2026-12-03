import { describe, it, expect } from "vitest";
import {
  calculateWithEmissionFactor,
  calculateDirectCo2e,
  calculateWithCustomFactor,
  applyPercentageSplit,
  determineScope2Method,
  aggregateByScope,
  roundToSignificantFigures,
  SAFE_SIGNIFICANT_FIGURES,
  type EmissionFactorInput,
} from "../../server/calculations";

const baseEf: EmissionFactorInput = {
  co2Factor: 2.0,
  ch4Factor: 0.1,
  n2oFactor: 0.05,
  co2eFactor: 2.31,
  activityType: "Natural Gas",
  unit: "kgCO2e/kWh",
  source: "IPCC",
  sourceYear: "2023",
  methodology: "AR5",
  isMarketBased: false,
  isLocationBased: true,
  gwpSource: "AR5",
};

describe("calculateWithEmissionFactor", () => {
  it("calculates CO2e correctly for a simple activity", () => {
    const result = calculateWithEmissionFactor(100, "kWh", baseEf);
    expect(result.co2e_kg).toBeCloseTo(231, 0);
    expect(result.co2_kg).toBeCloseTo(200, 0);
    expect(result.ch4_kg).toBeCloseTo(10, 0);
    expect(result.n2o_kg).toBeCloseTo(5, 0);
  });

  it("returns zero emissions for zero activity", () => {
    const result = calculateWithEmissionFactor(0, "kWh", baseEf);
    expect(result.co2e_kg).toBe(0);
    expect(result.co2_kg).toBe(0);
    expect(result.ch4_kg).toBe(0);
    expect(result.n2o_kg).toBe(0);
  });

  it("uses the emission factor's gwpSource", () => {
    const ef: EmissionFactorInput = { ...baseEf, gwpSource: "AR6" };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(result.gwpUsed).toBe("AR6");
  });

  it("defaults gwpUsed to AR5 when gwpSource is null", () => {
    const ef: EmissionFactorInput = { ...baseEf, gwpSource: null };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(result.gwpUsed).toBe("AR5");
  });

  it("marks market-based approach in calcMethod", () => {
    const ef: EmissionFactorInput = { ...baseEf, isMarketBased: true };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(result.calcMethod).toContain("Market-based");
  });

  it("marks location-based approach in calcMethod", () => {
    const result = calculateWithEmissionFactor(100, "kWh", baseEf);
    expect(result.calcMethod).toContain("Location-based");
  });

  it("handles zero co2Factor gracefully", () => {
    const ef: EmissionFactorInput = { ...baseEf, co2Factor: 0 };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(result.co2_kg).toBe(0);
  });

  it("includes activity and factor info in calcMethod", () => {
    const result = calculateWithEmissionFactor(100, "kWh", baseEf);
    expect(result.calcMethod).toContain("Activity: 100 kWh");
    expect(result.calcMethod).toContain("EF: 2.31");
    expect(result.calcMethod).toContain("Total CO2e");
  });

  it("uses AR5 GWP values for CH4 and N2O in calcMethod", () => {
    const result = calculateWithEmissionFactor(100, "kWh", { ...baseEf, gwpSource: "AR5" });
    expect(result.calcMethod).toContain("GWP=28"); // CH4 AR5
    expect(result.calcMethod).toContain("GWP=265"); // N2O AR5
  });

  it("uses AR6 GWP values for CH4 and N2O in calcMethod", () => {
    const result = calculateWithEmissionFactor(100, "kWh", { ...baseEf, gwpSource: "AR6" });
    expect(result.calcMethod).toContain("GWP=27)"); // CH4 AR6, non-fossil (combustion)
    expect(result.calcMethod).toContain("GWP=273"); // N2O AR6
  });

  it("does not invent GWPs for factors published as CO2e totals", () => {
    const result = calculateWithEmissionFactor(100, "kWh", { ...baseEf, gwpSource: "see DESNZ 2026 methodology paper" });
    expect(result.calcMethod).toContain("GWP: see DESNZ 2026 methodology paper");
    expect(result.calcMethod).toContain("GWP=n/a (CO2e total published)");
  });

  it("uses AR4 GWP values for CH4 and N2O in calcMethod", () => {
    const result = calculateWithEmissionFactor(100, "kWh", { ...baseEf, gwpSource: "AR4" });
    expect(result.calcMethod).toContain("GWP=25"); // CH4 AR4
    expect(result.calcMethod).toContain("GWP=298"); // N2O AR4
  });

  it("produces a methodologyRef from source and sourceYear", () => {
    const result = calculateWithEmissionFactor(100, "kWh", baseEf);
    expect(result.methodologyRef).toBe("AR5");
  });

  it("falls back to source+sourceYear when methodology is null", () => {
    const ef: EmissionFactorInput = { ...baseEf, methodology: null };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(result.methodologyRef).toContain("IPCC");
    expect(result.methodologyRef).toContain("2023");
  });

  it("is precise for large activity data", () => {
    const result = calculateWithEmissionFactor(1_000_000, "kWh", baseEf);
    expect(result.co2e_kg).toBeCloseTo(2_310_000, 0);
  });
});

describe("calculateDirectCo2e", () => {
  it("uses kgCO2e value as-is", () => {
    const result = calculateDirectCo2e(500, "kgCO2e");
    expect(result.co2e_kg).toBe(500);
    expect(result.co2_kg).toBe(500);
  });

  it("converts tCO2e to kgCO2e correctly", () => {
    const result = calculateDirectCo2e(1, "tCO2e");
    expect(result.co2e_kg).toBe(1000);
  });

  it("converts 2.5 tCO2e to 2500 kgCO2e", () => {
    const result = calculateDirectCo2e(2.5, "tCO2e");
    expect(result.co2e_kg).toBe(2500);
  });

  it("sets ch4 and n2o to zero for direct entries", () => {
    const result = calculateDirectCo2e(100, "kgCO2e");
    expect(result.ch4_kg).toBe(0);
    expect(result.n2o_kg).toBe(0);
  });

  it("includes the unit in calcMethod", () => {
    const result = calculateDirectCo2e(100, "tCO2e");
    expect(result.calcMethod).toContain("100 tCO2e");
    expect(result.calcMethod).toContain("Converted");
  });

  it("includes custom factor source in calcMethod", () => {
    const result = calculateDirectCo2e(100, "kgCO2e", "My Utility Bill");
    expect(result.calcMethod).toContain("My Utility Bill");
  });

  it("falls back to 'User provided' in methodologyRef when no source given", () => {
    const result = calculateDirectCo2e(100, "kgCO2e");
    expect(result.methodologyRef).toContain("User provided");
  });
});

describe("calculateWithCustomFactor", () => {
  it("multiplies activity by custom factor", () => {
    const result = calculateWithCustomFactor(200, "litres", 2.5);
    expect(result.co2e_kg).toBe(500);
    expect(result.co2_kg).toBe(500);
  });

  it("returns zero for zero activity", () => {
    const result = calculateWithCustomFactor(0, "litres", 2.5);
    expect(result.co2e_kg).toBe(0);
  });

  it("returns zero for zero custom factor", () => {
    const result = calculateWithCustomFactor(200, "litres", 0);
    expect(result.co2e_kg).toBe(0);
  });

  it("sets ch4 and n2o to zero", () => {
    const result = calculateWithCustomFactor(200, "litres", 2.5);
    expect(result.ch4_kg).toBe(0);
    expect(result.n2o_kg).toBe(0);
  });

  it("includes custom factor info in calcMethod", () => {
    const result = calculateWithCustomFactor(200, "litres", 2.5, "My source");
    expect(result.calcMethod).toContain("Custom EF: 2.5 kgCO2e/litres");
    expect(result.calcMethod).toContain("My source");
  });

  it("uses methodologyRef with source", () => {
    const result = calculateWithCustomFactor(200, "litres", 2.5, "My source");
    expect(result.methodologyRef).toContain("My source");
  });
});

describe("applyPercentageSplit", () => {
  const baseResult = {
    co2_kg: 100,
    ch4_kg: 10,
    n2o_kg: 5,
    co2e_kg: 200,
    calcMethod: "base calc",
    methodologyRef: "ref",
    gwpUsed: "AR5",
  };

  it("applies 50% split correctly", () => {
    const result = applyPercentageSplit(baseResult, 50);
    expect(result.co2e_kg).toBe(100);
    expect(result.co2_kg).toBe(50);
    expect(result.ch4_kg).toBe(5);
    expect(result.n2o_kg).toBe(2.5);
  });

  it("applies 25% split correctly", () => {
    const result = applyPercentageSplit(baseResult, 25);
    expect(result.co2e_kg).toBe(50);
  });

  it("does not apply split when percentage is 0", () => {
    const result = applyPercentageSplit(baseResult, 0);
    expect(result.co2e_kg).toBe(200);
  });

  it("does not apply split when percentage is 100", () => {
    const result = applyPercentageSplit(baseResult, 100);
    expect(result.co2e_kg).toBe(200);
  });

  it("appends split info to calcMethod", () => {
    const result = applyPercentageSplit(baseResult, 50, "Shared building cost");
    expect(result.calcMethod).toContain("Split: 50%");
    expect(result.calcMethod).toContain("Shared building cost");
  });

  it("does not modify original result object", () => {
    applyPercentageSplit(baseResult, 50);
    expect(baseResult.co2e_kg).toBe(200);
  });
});

describe("determineScope2Method", () => {
  const factors = [
    { id: "loc-1", isMarketBased: false },
    { id: "mkt-1", isMarketBased: true },
    { id: "loc-2", isMarketBased: false },
  ];

  it("returns 'location' when all entries use location-based factors", () => {
    const entries = [{ emissionFactorId: "loc-1" }, { emissionFactorId: "loc-2" }];
    expect(determineScope2Method(entries, factors)).toBe("location");
  });

  it("returns 'both' when at least one entry uses a market-based factor", () => {
    const entries = [{ emissionFactorId: "loc-1" }, { emissionFactorId: "mkt-1" }];
    expect(determineScope2Method(entries, factors)).toBe("both");
  });

  it("returns 'location' for empty entries", () => {
    expect(determineScope2Method([], factors)).toBe("location");
  });

  it("returns 'location' when entry factor is not found in factors list", () => {
    const entries = [{ emissionFactorId: "unknown" }];
    expect(determineScope2Method(entries, factors)).toBe("location");
  });

  it("returns 'location' when entries have null emissionFactorId", () => {
    const entries = [{ emissionFactorId: null }];
    expect(determineScope2Method(entries, factors)).toBe("location");
  });
});

describe("aggregateByScope", () => {
  it("sums entries by scope correctly", () => {
    const entries = [
      { scope: 1, totalCo2e: 100 },
      { scope: 1, totalCo2e: 200 },
      { scope: 2, totalCo2e: 150 },
      { scope: 3, totalCo2e: 50 },
    ];
    const result = aggregateByScope(entries);
    expect(result.scope1Total).toBe(300);
    expect(result.scope2Total).toBe(150);
    expect(result.scope3Total).toBe(50);
    expect(result.grandTotal).toBe(500);
  });

  it("returns zeros for empty entries", () => {
    const result = aggregateByScope([]);
    expect(result.scope1Total).toBe(0);
    expect(result.scope2Total).toBe(0);
    expect(result.scope3Total).toBe(0);
    expect(result.grandTotal).toBe(0);
  });

  it("handles null totalCo2e gracefully", () => {
    const entries = [{ scope: 1, totalCo2e: null }, { scope: 2, totalCo2e: 100 }];
    const result = aggregateByScope(entries);
    expect(result.scope1Total).toBe(0);
    expect(result.scope2Total).toBe(100);
  });

  it("handles single scope correctly", () => {
    const entries = [{ scope: 2, totalCo2e: 250 }];
    const result = aggregateByScope(entries);
    expect(result.scope1Total).toBe(0);
    expect(result.scope2Total).toBe(250);
    expect(result.scope3Total).toBe(0);
    expect(result.grandTotal).toBe(250);
  });

  it("ignores NaN/Infinity entries instead of poisoning totals", () => {
    const entries = [
      { scope: 1, totalCo2e: 100 },
      { scope: 1, totalCo2e: Number.NaN },
      { scope: 2, totalCo2e: Number.POSITIVE_INFINITY },
      { scope: 3, totalCo2e: 50 },
    ];
    const result = aggregateByScope(entries);
    expect(result.scope1Total).toBe(100);
    expect(result.scope2Total).toBe(0);
    expect(result.scope3Total).toBe(50);
    expect(result.grandTotal).toBe(150);
    expect(Number.isFinite(result.grandTotal)).toBe(true);
  });
});

describe("roundToSignificantFigures", () => {
  it("returns 0 for 0", () => {
    expect(roundToSignificantFigures(0)).toBe(0);
  });

  it("returns 0 for NaN", () => {
    expect(roundToSignificantFigures(Number.NaN)).toBe(0);
  });

  it("returns 0 for Infinity and -Infinity", () => {
    expect(roundToSignificantFigures(Number.POSITIVE_INFINITY)).toBe(0);
    expect(roundToSignificantFigures(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it("eliminates classic 0.1 + 0.2 floating-point noise", () => {
    expect(roundToSignificantFigures(0.1 + 0.2)).toBe(0.3);
  });

  it("preserves significant digits for very small numbers", () => {
    const tiny = 1.234567890123e-9;
    expect(roundToSignificantFigures(tiny)).toBeCloseTo(tiny, 20);
  });

  it("preserves significant digits for very large numbers", () => {
    const huge = 1.23456789012e9;
    expect(roundToSignificantFigures(huge)).toBe(huge);
  });

  it("uses the configured default sig fig count", () => {
    expect(SAFE_SIGNIFICANT_FIGURES).toBeGreaterThanOrEqual(10);
    expect(SAFE_SIGNIFICANT_FIGURES).toBeLessThanOrEqual(15);
  });
});

describe("Floating-point safety in calculations", () => {
  it("calculateWithEmissionFactor handles 1,000,000 kWh without precision noise", () => {
    const result = calculateWithEmissionFactor(1_000_000, "kWh", baseEf);
    expect(Number.isFinite(result.co2e_kg)).toBe(true);
    expect(Number.isNaN(result.co2e_kg)).toBe(false);
    expect(result.co2e_kg).toBe(2_310_000);
  });

  it("calculateWithEmissionFactor handles very small emission factors safely", () => {
    const ef: EmissionFactorInput = {
      ...baseEf,
      co2Factor: 1e-12,
      ch4Factor: 1e-15,
      n2oFactor: 1e-18,
      co2eFactor: 1e-12,
    };
    const result = calculateWithEmissionFactor(1_000_000, "kWh", ef);
    expect(Number.isFinite(result.co2_kg)).toBe(true);
    expect(Number.isFinite(result.ch4_kg)).toBe(true);
    expect(Number.isFinite(result.n2o_kg)).toBe(true);
    expect(Number.isFinite(result.co2e_kg)).toBe(true);
  });

  it("calculateWithEmissionFactor never returns NaN when factors are NaN", () => {
    const ef: EmissionFactorInput = {
      ...baseEf,
      co2Factor: Number.NaN,
      ch4Factor: Number.NaN,
      n2oFactor: Number.NaN,
      co2eFactor: Number.NaN,
    };
    const result = calculateWithEmissionFactor(100, "kWh", ef);
    expect(Number.isNaN(result.co2_kg)).toBe(false);
    expect(Number.isNaN(result.ch4_kg)).toBe(false);
    expect(Number.isNaN(result.n2o_kg)).toBe(false);
    expect(Number.isNaN(result.co2e_kg)).toBe(false);
    expect(result.co2e_kg).toBe(0);
  });

  it("calculateWithEmissionFactor never returns Infinity when activityData is Infinity", () => {
    const result = calculateWithEmissionFactor(
      Number.POSITIVE_INFINITY,
      "kWh",
      baseEf,
    );
    expect(Number.isFinite(result.co2e_kg)).toBe(true);
    expect(result.co2e_kg).toBe(0);
  });

  it("calculateWithCustomFactor handles huge activity x small factor without overflow", () => {
    const result = calculateWithCustomFactor(1_000_000_000, "litres", 1e-9);
    expect(Number.isFinite(result.co2e_kg)).toBe(true);
    expect(result.co2e_kg).toBeCloseTo(1, 6);
  });

  it("calculateDirectCo2e handles NaN input gracefully", () => {
    const result = calculateDirectCo2e(Number.NaN, "kgCO2e");
    expect(result.co2e_kg).toBe(0);
    expect(Number.isFinite(result.co2e_kg)).toBe(true);
  });

  it("applyPercentageSplit handles NaN inputs gracefully", () => {
    const dirty = {
      co2_kg: Number.NaN,
      ch4_kg: 10,
      n2o_kg: 5,
      co2e_kg: 200,
      calcMethod: "x",
      methodologyRef: "y",
      gwpUsed: "AR5",
    };
    const result = applyPercentageSplit(dirty, 50);
    expect(Number.isNaN(result.co2_kg)).toBe(false);
    expect(result.co2_kg).toBe(0);
    expect(result.co2e_kg).toBe(100);
  });

  it("rounding eliminates accumulated noise across multiplied factors", () => {
    const ef: EmissionFactorInput = {
      ...baseEf,
      co2eFactor: 0.1,
    };
    const result = calculateWithEmissionFactor(3, "kWh", ef);
    expect(result.co2e_kg).toBe(0.3);
  });
});
