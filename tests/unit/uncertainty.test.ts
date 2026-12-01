import { describe, it, expect } from "vitest";
import { combineUncertainty, uncertaintyRating } from "../../shared/uncertainty";

describe("inventory uncertainty", () => {
  it("rates on the GHG Protocol scale", () => {
    expect([4, 12, 25, 40].map(uncertaintyRating)).toEqual(["High", "Good", "Fair", "Poor"]);
  });

  it("combines independent sources in quadrature", () => {
    // Two equal 100 t sources at ±10%: sqrt(10² + 10²) / 200 = ±7.07%
    const u = combineUncertainty([
      { id: "a", scope: 1, totalCo2e: 100_000, uncertaintyPct: 10 },
      { id: "b", scope: 2, totalCo2e: 100_000, uncertaintyPct: 10 },
    ], () => 1);
    expect(u.totalT).toBe(200);
    expect(u.pct).toBeCloseTo(7.071, 2);
    expect(u.lowT).toBeCloseTo(185.86, 1);
    expect(u.rating).toBe("Good");
    expect(u.byScope[1].pct).toBeCloseTo(10);
  });

  it("uses data quality defaults and names the biggest drivers", () => {
    const u = combineUncertainty([
      { id: "measured", scope: 2, totalCo2e: 900_000, uncertaintyPct: null },
      { id: "spend", scope: 3, totalCo2e: 100_000, uncertaintyPct: null },
    ], (id) => (id === "measured" ? 1 : 5));
    // sqrt((0.05·900)² + (0.5·100)²) / 1000 = sqrt(2025 + 2500)/1000 = 6.73%
    expect(u.pct).toBeCloseTo(6.727, 2);
    expect(u.drivers[0]).toMatchObject({ id: "spend", pct: 50, usedDefault: true });
    expect(u.drivers[0].varianceShare).toBeCloseTo(2500 / 4525, 3);
  });

  it("handles an empty inventory", () => {
    expect(combineUncertainty([], () => 3)).toMatchObject({ totalT: 0, pct: null, rating: null });
  });
});
