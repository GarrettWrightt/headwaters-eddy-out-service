import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { recommendFactors, terms } from "../../shared/factor-recommendation";

const lib = JSON.parse(readFileSync(join(process.cwd(), "data", "emission_factors.json"), "utf-8")).factors.map((f: any) => ({ ...f, id: f.libraryId, isActive: true }));
const rec = (input: any) => recommendFactors(lib, input);

describe("method-aware factor recommendation", () => {
  it("normalizes publisher vocabulary", () => {
    expect(terms("Petrol - company cars, Jan 2025")).toEqual(["gasoline", "company", "car"]);
    expect(terms("Diesel buses")).toEqual(["diesel", "bus"]);
    expect(terms("Natural gas boilers")).toContain("naturalgas");
  });

  it("picks the eGRID subregion for location-based electricity and explains market-based", () => {
    const r = rec({ scope: 2, scopeCategory: "purchased_electricity", description: "Grid electricity", activityUnit: "kWh", location: { country: "US", stateProvince: "CO" } });
    expect(r.method).toBe("location");
    expect(r.recommended!.match).toBe("subnational");
    expect(r.recommended!.factor.regionCode).toMatch(/RMPA$/);
    expect(r.confidence).toBe("high");
    expect(r.guidance.join(" ")).toMatch(/contractual instruments/);
  });

  it("uses the province for Canada and Ember for countries without an official national factor", () => {
    expect(rec({ scope: 2, scopeCategory: "purchased_electricity", activityUnit: "kWh", location: { country: "CA", stateProvince: "QC" } }).recommended!.factor.regionCode).toBe("CA-QC");
    const fr = rec({ scope: 2, scopeCategory: "purchased_electricity", activityUnit: "kWh", location: { country: "FR" } });
    expect(fr.recommended!.factor.source).toBe("Ember");
  });

  it("matches the fuel in the description and the project's country for activity data", () => {
    const us = rec({ scope: 1, scopeCategory: "stationary_combustion", description: "Natural gas boilers", activityUnit: "US therms", location: { country: "US", stateProvince: "CO" } });
    expect(us.method).toBe("activity");
    expect(us.recommended!.factor.activityType).toMatch(/natural gas/i);
    expect(us.recommended!.factor.country).toBe("US");
    const uk = rec({ scope: 1, scopeCategory: "mobile_combustion", description: "Diesel vans", activityUnit: "litres", location: { country: "GB" } });
    expect(uk.recommended!.factor.country).toBe("GB");
    expect(uk.recommended!.factor.activityType + " " + (uk.recommended!.factor.subcategory ?? "")).toMatch(/diesel/i);
    expect(uk.recommended!.reasons.join(" ")).toMatch(/Fuel-based factor/);
  });

  it("never recommends a factor whose unit cannot take the entered quantity", () => {
    const r = rec({ scope: 1, scopeCategory: "stationary_combustion", description: "Natural gas", activityUnit: "US therms", location: { country: "US" } });
    for (const s of [r.recommended!, ...r.alternatives]) expect(s.factor.unit).not.toMatch(/litre|gallon|scf|cubic/i);
    expect(r.excludedForUnit).toBeGreaterThan(0);
  });

  it("switches to spend-based for currency and finds the category from the description", () => {
    const r = rec({ scope: 3, scopeCategory: "cat1_purchased_goods", description: "Software subscriptions", activityUnit: "USD", location: { country: "US" } });
    expect(r.method).toBe("spend");
    expect(r.recommended!.factor.activityType).toMatch(/^Software Publishers/);
    expect(r.guidance[0]).toMatch(/least precise/);
    const travel = rec({ scope: 3, scopeCategory: "cat6_business_travel", description: "Airfare", activityUnit: "USD", location: { country: "US" } });
    expect(travel.recommended!.factor.activityType).toMatch(/Air Transportation/);
  });

  it("flags a proxy when the library has nothing for the location", () => {
    const r = rec({ scope: 1, scopeCategory: "mobile_combustion", description: "Diesel trucks", activityUnit: "litres", location: { country: "BR" } });
    expect(r.recommended!.match).toBe("proxy");
    expect(r.confidence).toBe("low");
    expect(r.guidance.join(" ")).toMatch(/proxy/);
  });
});

describe("recommendations for common real-world inputs", () => {
  const top = (scope: number, scopeCategory: string, description: string, activityUnit: string, location: any) =>
    rec({ scope, scopeCategory, description, activityUnit, location });

  it("never lands on well-to-tank rows outside Category 3", () => {
    for (const [cat, desc, unit, loc] of [["cat4_upstream_transport", "Truck freight", "tonne-km", { country: "US" }], ["cat7_commuting", "Commuting by car", "km", { country: "GB" }], ["cat6_business_travel", "Rail", "passenger-km", { country: "GB" }]] as const) {
      const r = top(3, cat, desc, unit, loc);
      expect(r.recommended!.factor.subcategory ?? "").not.toMatch(/^WTT-/);
    }
  });

  it("picks the fuel, not a specialised variant or a vehicle word", () => {
    expect(top(1, "mobile_combustion", "Gasoline - company cars", "US gallons", { country: "US" }).recommended!.factor.activityType).toMatch(/^Motor Gasoline/);
    const diesel = top(1, "mobile_combustion", "Diesel trucks", "US gallons", { country: "US" }).recommended!.factor;
    expect(diesel.activityType).toMatch(/^Diesel Fuel/);
    expect(diesel.country).toBe("US");
    expect(top(1, "stationary_combustion", "Propane", "US gallons", { country: "US" }).recommended!.factor.activityType).toBe("Propane");
    expect(top(3, "cat5_waste", "Mixed waste to landfill", "tonnes", { country: "US" }).recommended!.factor.activityType).toBe("Mixed MSW");
  });

  it("uses AR6 GWPs for refrigerants wherever the site is", () => {
    for (const country of ["US", "GB", "AU"]) {
      const r = top(1, "fugitive_emissions", "R-410A top-up", "kg", { country });
      expect(r.recommended!.factor).toMatchObject({ co2eFactor: 2256, gwpSource: "AR6" });
    }
  });

  it("finds commuting and leased-asset factors that were unreachable before", () => {
    expect(top(3, "cat7_commuting", "Employee commuting by car", "km", { country: "GB" }).recommended!.factor.activityType).toBe("Average car (Unknown)");
    expect(top(3, "cat8_upstream_leased", "Leased van diesel", "km", { country: "GB" }).recommended).not.toBeNull();
  });

  it("asks the user to choose when several factors fit equally", () => {
    const r = top(1, "stationary_combustion", "Heating oil", "litres", { country: "CA", stateProvince: "ON" });
    expect(r.recommended!.factor.activityType).toMatch(/Light Fuel Oil/);
    expect(r.confidence).toBe("low");
    expect(r.guidance.join(" ")).toMatch(/Several factors fit equally/);
  });
});
