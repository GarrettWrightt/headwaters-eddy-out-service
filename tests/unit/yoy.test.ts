import { describe, it, expect } from "vitest";
import { compareInventories, normalizeDescription, type YoyEntry } from "../../shared/yoy";

const e = (description: string, activityData: number | null, kg: number, extra: Partial<YoyEntry> = {}): YoyEntry => ({
  scope: 2, scopeCategory: "purchased_electricity", description, activityData, activityUnit: "kWh", totalCo2e: kg, ...extra,
});

describe("year-over-year comparison", () => {
  it("normalizes month and year noise out of descriptions", () => {
    expect(normalizeDescription("Electricity - Jan 2024")).toBe("electricity");
    expect(normalizeDescription("Software (spend-based)")).toBe("software");
  });

  it("splits a change exactly into activity and factor effects", () => {
    // 100,000 kWh at 0.5 → 120,000 kWh at 0.4 kg/kWh
    const c = compareInventories([e("Electricity Jan 2024", 50_000, 25_000), e("Electricity Feb 2024", 50_000, 25_000)], [e("Electricity 2025", 120_000, 48_000)]);
    const s = c.sources[0];
    expect(s.kind).toBe("both");
    expect(s.deltaT).toBeCloseTo(-2);
    expect(s.activityEffectT).toBeCloseTo(10); // +20,000 kWh × 0.5
    expect(s.factorEffectT).toBeCloseTo(-12);  // -0.1 × 120,000
    expect(s.activityEffectT! + s.factorEffectT!).toBeCloseTo(s.deltaT);
    expect(c.effects).toMatchObject({ activityT: 10, factorT: -12 });
    expect(c.highlights[0]).toMatch(/fell 4\.0%/);
  });

  it("reports new and removed sources and pairs a renamed one", () => {
    const prev = [e("Main meter", 1000, 400), e("Diesel", 100, 268, { scope: 1, scopeCategory: "mobile_combustion", activityUnit: "L" })];
    const cur = [e("Meter A", 1000, 380), e("Air travel", 5000, 900, { scope: 3, scopeCategory: "cat6_business_travel", activityUnit: "passenger-km" })];
    const c = compareInventories(prev, cur);
    expect(c.sources.find((s) => s.label === "Meter A (was Main meter)")?.kind).toBe("both");
    expect(c.effects.newSourcesT).toBeCloseTo(0.9);
    expect(c.effects.removedSourcesT).toBeCloseTo(-0.268);
    expect(c.byScope.find((s) => s.scope === 1)!.deltaT).toBeCloseTo(-0.268);
  });

  it("leaves unit changes unexplained instead of guessing", () => {
    const c = compareInventories([e("Gas", 100, 500, { scope: 1, scopeCategory: "stationary_combustion", activityUnit: "therm" })], [e("Gas", 3000, 550, { scope: 1, scopeCategory: "stationary_combustion", activityUnit: "kWh" })]);
    const both = c.sources.find((s) => s.kind === "both");
    expect(both?.unexplainedT).toBeCloseTo(0.05);
    expect(both?.activityEffectT).toBeNull();
  });
});
