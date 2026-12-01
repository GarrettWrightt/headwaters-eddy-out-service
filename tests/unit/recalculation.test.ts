import { describe, it, expect } from "vitest";
import { assessRecalculation, isBaseYearInventory, type InventorySnapshot } from "../../shared/recalculation";

const snap = (totalMarketT: number, scope3T = totalMarketT - 30): InventorySnapshot => ({ at: "2026-01-01T00:00:00.000Z", scope1T: 10, scope2LocationT: 25, scope2MarketT: 20, scope3T, totalMarketT, entryCount: 5 });

describe("base-year recalculation check", () => {
  it("reports no snapshot before the first approval", () => {
    expect(assessRecalculation(null, snap(100), 5, true).status).toBe("no_snapshot");
  });

  it("separates unchanged, below-threshold and significant changes", () => {
    expect(assessRecalculation(snap(100), snap(100), 5, true).status).toBe("unchanged");
    const small = assessRecalculation(snap(100), snap(103), 5, true);
    expect(small).toMatchObject({ status: "below_threshold", deltaT: 3 });
    expect(small.deltaPct).toBeCloseTo(3);
    const big = assessRecalculation(snap(100), snap(92), 5, true);
    expect(big.status).toBe("significant");
    expect(big.message).toMatch(/Recalculate the base year/);
    expect(big.byScope.find((s) => s.scope === "Scope 3")!.deltaT).toBe(-8);
    expect(assessRecalculation(snap(100), snap(92), 5, false).message).toMatch(/Disclose the restatement/);
  });

  it("flags offsetting changes between scopes as changed, not unchanged", () => {
    const moved = { ...snap(100), scope1T: 15, scope3T: 65 };
    expect(assessRecalculation(snap(100), moved, 5, true).status).toBe("below_threshold");
  });

  it("recognizes a base-year inventory from its period", () => {
    expect(isBaseYearInventory({ baselineYear: "2024", reportingPeriodStart: "2024-01-01" })).toBe(true);
    expect(isBaseYearInventory({ baselineYear: "2022", reportingPeriodStart: "2024-01-01" })).toBe(false);
    expect(isBaseYearInventory({ baselineYear: null, reportingPeriodStart: "2024-01-01" })).toBe(false);
  });
});
