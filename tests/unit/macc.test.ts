import { describe, it, expect } from "vitest";
import { buildMacc, capitalRecoveryFactor, costPerTonne, suggestActions, targetGap, type PlanAction } from "../../shared/macc";

const act = (id: string, abatementT: number, capex: number | null, annualSavings: number | null, status = "planned", lifetimeYears = 10): PlanAction =>
  ({ id, name: id, category: "efficiency", scope: 2, abatementT, capex, annualSavings, lifetimeYears, status });

describe("reduction plan maths", () => {
  it("annualizes capex with the capital recovery factor", () => {
    expect(capitalRecoveryFactor(0, 10)).toBeCloseTo(0.1);
    expect(capitalRecoveryFactor(0.08, 10)).toBeCloseTo(0.14903, 4);
  });

  it("computes cost per tonne, negative when the action pays back", () => {
    expect(costPerTonne(act("led", 10, 10_000, 3_000))).toBeCloseTo((10_000 * 0.14903 - 3_000) / 10, 1);
    expect(costPerTonne(act("led", 10, 10_000, 3_000))!).toBeLessThan(0);
    expect(costPerTonne(act("x", 10, null, null))).toBeNull();
    expect(costPerTonne(act("x", 0, 100, 0))).toBeNull();
  });

  it("orders the curve cheapest first with cumulative abatement", () => {
    const { bars, uncosted } = buildMacc([act("ppa", 50, 0, -2_000), act("led", 10, 10_000, 3_000), act("idea", 5, null, null)]);
    expect(bars.map((b) => b.id)).toEqual(["led", "ppa"]);
    expect(bars[1].startT).toBe(10);
    expect(bars[1].costPerTonne).toBeCloseTo(40);
    expect(uncosted.map((a) => a.id)).toEqual(["idea"]);
  });

  it("measures plan coverage against a target", () => {
    const g = targetGap({ targetYear: "2030", baselineT: 1000, reductionPct: 30 }, 950, [act("a", 100, null, null), act("b", 50, null, null, "done")]);
    expect(g.targetT).toBe(700);
    expect(g.requiredT).toBe(250);
    expect(g.plannedT).toBe(100);
    expect(g.doneT).toBe(50);
    expect(g.coverage).toBeCloseTo(0.4);
    expect(g.gapT).toBe(150);
  });

  it("sizes starter actions from the inventory", () => {
    const s = suggestActions({ purchased_electricity: 3000, mobile_combustion: 130 });
    expect(s.find((x) => x.category === "renewable_electricity")?.abatementT).toBe(2700);
    expect(s.find((x) => x.category === "electrification")?.abatementT).toBe(91);
    expect(s.some((x) => x.category === "refrigerants")).toBe(false);
  });
});
