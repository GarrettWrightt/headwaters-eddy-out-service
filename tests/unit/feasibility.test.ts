import { describe, it, expect } from "vitest";
import {
  generateFeasibilityAssessment,
  resolveGrid,
} from "@/lib/feasibility";
import type { EmissionEntry } from "@shared/schema";

function entry(partial: Partial<EmissionEntry>): EmissionEntry {
  return {
    id: Math.random().toString(36).slice(2),
    projectId: "p1",
    scope: 2,
    scopeCategory: "purchased_electricity",
    description: "test",
    activityData: 1,
    activityUnit: "kWh",
    emissionFactorId: null,
    customEmissionFactor: null,
    customFactorSource: null,
    co2Emissions: null,
    ch4Emissions: null,
    n2oEmissions: null,
    totalCo2e: 0,
    percentageSplit: null,
    splitNotes: null,
    cost: null,
    costCurrency: "USD",
    dataQuality: "measured",
    evidenceReference: null,
    notes: null,
    calculationMethod: null,
    verificationStatus: "unverified",
    verifiedBy: null,
    verifiedAt: null,
    methodologyReference: null,
    gwpSource: "AR5",
    uncertaintyPct: null,
    createdAt: null,
    updatedAt: null,
    ...partial,
  } as EmissionEntry;
}

describe("resolveGrid", () => {
  it("resolves a known high-carbon country", () => {
    const g = resolveGrid("India");
    expect(g.resolved).toBe(true);
    expect(g.tier).toBe("high");
    expect(g.intensity).toBeGreaterThan(0.45);
  });

  it("resolves a known low-carbon country", () => {
    const g = resolveGrid("Norway");
    expect(g.resolved).toBe(true);
    expect(g.tier).toBe("low");
  });

  it("falls back to the global average for unknown / empty locations", () => {
    const g = resolveGrid("");
    expect(g.resolved).toBe(false);
    expect(g.label).toBe("Global average");
    expect(g.tier).toBe("moderate");
  });

  it("matches case-insensitively and on multi-word phrases", () => {
    expect(resolveGrid("USA").label).toBe("United States");
    expect(resolveGrid("london, united kingdom").label).toBe("United Kingdom");
  });

  it("resolves the bare 'US' code to United States", () => {
    expect(resolveGrid("US").label).toBe("United States");
    expect(resolveGrid("us").label).toBe("United States");
  });

  it("does not false-positive short codes inside longer words", () => {
    // "Ukraine" contains "uk" but must not resolve to United Kingdom.
    expect(resolveGrid("Ukraine").resolved).toBe(false);
    expect(resolveGrid("Ukraine").label).toBe("Global average");
  });
});

describe("generateFeasibilityAssessment", () => {
  it("returns no recommendations when there is no data", () => {
    const a = generateFeasibilityAssessment([], "United States");
    expect(a.hasData).toBe(false);
    expect(a.recommendations).toHaveLength(0);
    expect(a.totalPotentialKg).toBe(0);
  });

  it("recommends renewable electricity for purchased-electricity emissions", () => {
    const a = generateFeasibilityAssessment(
      [entry({ scope: 2, scopeCategory: "purchased_electricity", totalCo2e: 10000 })],
      "United States",
    );
    const rec = a.recommendations.find((r) => r.id === "renewable-electricity");
    expect(rec).toBeTruthy();
    expect(rec!.applicableKg).toBe(10000);
    expect(rec!.impactKg).toBeCloseTo(8500, 5);
  });

  it("does not surface levers for categories with no emissions", () => {
    const a = generateFeasibilityAssessment(
      [entry({ scope: 2, scopeCategory: "purchased_electricity", totalCo2e: 5000 })],
      "United States",
    );
    expect(a.recommendations.some((r) => r.scope === 3)).toBe(false);
    expect(a.recommendations.some((r) => r.id === "fleet-ev")).toBe(false);
  });

  it("scales electrification impact with grid cleanliness", () => {
    const dirty = generateFeasibilityAssessment(
      [entry({ scope: 1, scopeCategory: "mobile_combustion", totalCo2e: 10000 })],
      "India",
    ).recommendations.find((r) => r.id === "fleet-ev")!;
    const clean = generateFeasibilityAssessment(
      [entry({ scope: 1, scopeCategory: "mobile_combustion", totalCo2e: 10000 })],
      "Norway",
    ).recommendations.find((r) => r.id === "fleet-ev")!;
    expect(clean.impactKg).toBeGreaterThan(dirty.impactKg);
  });

  it("sorts recommendations by impact descending", () => {
    const a = generateFeasibilityAssessment(
      [
        entry({ scope: 2, scopeCategory: "purchased_electricity", totalCo2e: 20000 }),
        entry({ scope: 3, scopeCategory: "cat5_waste", totalCo2e: 1000 }),
      ],
      "United States",
    );
    for (let i = 1; i < a.recommendations.length; i++) {
      expect(a.recommendations[i - 1].impactKg).toBeGreaterThanOrEqual(a.recommendations[i].impactKg);
    }
  });

  it("surfaces the commuting lever for both the canonical and guided category keys", () => {
    const canonical = generateFeasibilityAssessment(
      [entry({ scope: 3, scopeCategory: "cat7_commuting", totalCo2e: 4000 })],
      "United States",
    );
    const guided = generateFeasibilityAssessment(
      [entry({ scope: 3, scopeCategory: "cat7_employee_commuting", totalCo2e: 4000 })],
      "United States",
    );
    expect(canonical.recommendations.find((r) => r.id === "commuting")?.applicableKg).toBe(4000);
    expect(guided.recommendations.find((r) => r.id === "commuting")?.applicableKg).toBe(4000);
  });

  it("does not double-count overlapping levers in total potential", () => {
    // Two Scope 2 levers target purchased_electricity; potential must not exceed the footprint.
    const a = generateFeasibilityAssessment(
      [entry({ scope: 2, scopeCategory: "purchased_electricity", totalCo2e: 10000 })],
      "United States",
    );
    expect(a.totalPotentialKg).toBeLessThanOrEqual(a.footprintKg);
    // best lever for electricity is 85%
    expect(a.totalPotentialKg).toBeCloseTo(8500, 5);
  });
});
