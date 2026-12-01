import { describe, it, expect } from "vitest";
import { upgradePaths, type UpgradeEntry } from "../../shared/upgrade-paths";

const e = (over: Partial<UpgradeEntry>): UpgradeEntry => ({ id: Math.random().toString(36), scope: 3, scopeCategory: "cat1_purchased_goods", description: "x", activityUnit: "USD", totalCo2e: 1000, dataQuality: "calculated", ...over });

describe("upgrade prompts", () => {
  it("turns spend lines into the quantity request behind them", () => {
    const [p] = upgradePaths([e({ description: "Travel - Airfare (spend-based)", scopeCategory: "cat6_business_travel", totalCo2e: 3000 })]);
    expect(p).toMatchObject({ action: "data_task", to: "Passenger-km by flight and class", task: { title: "Flight list for the year", scopeCategory: "cat6_business_travel" } });
    expect(upgradePaths([e({ description: "Utilities: Electricity" })])[0].task!.scopeCategory).toBe("purchased_electricity");
  });

  it("sends goods and services to the supplier", () => {
    const [p] = upgradePaths([e({ description: "Acme Steel (spend-based)" })]);
    expect(p).toMatchObject({ action: "supplier_request", supplierName: "Acme Steel" });
  });

  it("asks for measured data behind Scope 1 and 2 estimates, ranked by impact", () => {
    const out = upgradePaths([
      e({ scope: 1, scopeCategory: "stationary_combustion", description: "Gas estimate", activityUnit: "therms", dataQuality: "estimated", totalCo2e: 5000 }),
      e({ description: "Software (spend-based)", totalCo2e: 1000 }),
      e({ scope: 2, scopeCategory: "purchased_electricity", description: "Metered grid", activityUnit: "kWh", dataQuality: "measured", totalCo2e: 9000 }),
    ]);
    expect(out.map((p) => p.from)).toEqual(["Estimated quantity", "Spend-based"]);
  });

  it("skips what is already requested", () => {
    const entry = e({ description: "Waste removal" });
    expect(upgradePaths([entry], { openTaskTitles: new Set(["Waste hauler tonnage report"]) })).toHaveLength(0);
    expect(upgradePaths([e({ id: "s1", description: "Acme" })], { requestedEntryIds: new Set(["s1"]) })).toHaveLength(0);
  });
});
