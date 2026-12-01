import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { detectFuel, planCat3, type Cat3Entry } from "../../shared/cat3";

const lib = JSON.parse(readFileSync(join(process.cwd(), "data", "emission_factors.json"), "utf-8")).factors.map((f: any) => ({ ...f, id: f.libraryId }));
const e = (over: Partial<Cat3Entry>): Cat3Entry => ({ id: Math.random().toString(36), scope: 1, scopeCategory: "stationary_combustion", description: "Natural gas boilers", activityData: 1000, activityUnit: "kWh", totalCo2e: 183, ...over });

describe("Category 3 calculator", () => {
  it("recognises fuels with country-appropriate blends", () => {
    expect(detectFuel("Natural gas — heating", false)).toEqual(["Natural gas"]);
    expect(detectFuel("Diesel — company fleet", false)[0]).toBe("Diesel (100% mineral diesel)");
    expect(detectFuel("Diesel — company fleet", true)[0]).toBe("Diesel (average biofuel blend)");
    expect(detectFuel("Heating oil for the warehouse", false)).toEqual(["Gas oil"]);
    expect(detectFuel("Motor gasoline", false)[0]).toBe("Petrol (100% mineral petrol)");
    expect(detectFuel("Electricity", false)).toEqual([]);
  });

  it("calculates well-to-tank for fuels, converting units", () => {
    const plan = planCat3([
      e({ activityData: 1000, activityUnit: "US therms" }),
      e({ scopeCategory: "mobile_combustion", description: "Diesel fleet", activityData: 100, activityUnit: "US gallons" }),
    ], lib, { country: "US" });
    const gas = plan.lines[0], diesel = plan.lines[1];
    const gasF = lib.find((f: any) => f.activityType === "Natural gas" && f.unit === "kgCO2e/kWh (Gross CV)" && (f.subcategory ?? "").startsWith("WTT- fuels"));
    expect(gas.part).toBe("3a");
    expect(gas.activity).toBeCloseTo(29_300.1, 0);
    expect(gas.kg).toBeCloseTo(gas.activity * gasF.co2eFactor, 6);
    expect(diesel.activityUnit).toBe("litres");
    expect(diesel.activity).toBeCloseTo(378.54, 1);
    expect(plan.skipped).toHaveLength(0);
  });

  it("estimates grid losses outside the UK and uses DESNZ factors in the UK", () => {
    const us = planCat3([e({ scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 100_000, activityUnit: "kWh", totalCo2e: 40_000 })], lib, { country: "US", lossRatePct: 5 });
    expect(us.lines).toHaveLength(1);
    expect(us.lines[0]).toMatchObject({ part: "3c", estimated: true, factorId: null });
    expect(us.lines[0].kg).toBeCloseTo(40_000 * 0.05 / 0.95, 3);
    const uk = planCat3([e({ scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 100_000, activityUnit: "kWh", totalCo2e: 20_000 })], lib, { country: "GB" });
    expect(uk.lines.map((l) => l.part)).toEqual(["3b", "3c", "3c"]);
    expect(uk.lines.every((l) => !l.estimated)).toBe(true);
  });

  it("explains what it skips instead of guessing", () => {
    const plan = planCat3([e({ description: "Wood pellets" }), e({ description: "Diesel generator", activityData: 50, activityUnit: "gallons" })], lib, { country: "US" });
    expect(plan.lines).toHaveLength(0);
    expect(plan.skipped.map((s) => s.reason)).toEqual([expect.stringMatching(/not recognised/), expect.stringMatching(/compatible/)]);
  });
});
