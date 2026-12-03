import { describe, expect, it } from "vitest";
import { activityDenominator, activityUnitsCompatible, convertActivity, preferredActivityUnit, countryUnitText } from "../../shared/activity-units";
import { calculateWithEmissionFactor, aggregateByScope } from "../../server/calculations";
import { verifyEntry } from "../../shared/verification";
import { SCOPE_STEPS } from "../../client/src/lib/guided-questions";
import { questionForCountry, prefillQuestionQuantity, scope3ForCountry, factorSearchQuery } from "../../client/src/lib/activity-guidance";
import { SCOPE3_CATEGORIES } from "../../client/src/lib/scope3-categories";
import { importedActivityForCountry } from "../../client/src/lib/import-activity-units";

describe("dimension-safe activity units", () => {
  it.each([
    [1, "US gallons", "kgCO2e/litre", 3.785411784],
    [1, "UK imperial gallons", "litres", 4.54609],
    [1, "lb", "kg", 0.45359237],
    [1, "US short tons", "tonnes", 0.90718474],
    [1, "miles", "km", 1.609344],
    [1, "passenger-miles", "kgCO2e/passenger-km", 1.609344],
    [1, "ft²", "m2", 0.09290304],
    [1, "US therms", "kWh", 105.4804 / 3.6],
    [1, "US short ton-miles", "tonne-km", 0.90718474 * 1.609344],
    [1, "MWh", "kgCO2e/kWh", 1000],
  ])("converts %s %s into %s", (n, from, to, expected) => {
    expect(convertActivity(Number(n), String(from), String(to))).toBeCloseTo(Number(expected), 10);
  });
  it.each([["gallons", "litres"], ["ton", "kg"], ["miles", "passenger-km"], ["US gallons", "kWh"], ["USD", "GBP"], ["kg", "kWh"], ["widget", "kg"]])("rejects unsupported conversion %s → %s", (a, b) => {
    expect(() => convertActivity(1, a, b)).toThrow("Cannot convert");
    expect(activityUnitsCompatible(a, b)).toBe(false);
  });
  it("allows identical documented supplier units without inventing conversions", () => {
    expect(convertActivity(12, "kgCO2e/widget", "widget")).toBe(12);
  });
  it("retains dimension and source-unit meaning through a round trip", () => {
    expect(convertActivity(convertActivity(123.45, "litres", "US gallons"), "US gallons", "litres")).toBeCloseTo(123.45, 11);
    expect(activityDenominator("kgCO2e/kg")).toBe("kg");
    expect(countryUnitText("kgCO2e from 10 kg of waste", "US")).toBe("kgCO2e from 10 lb of waste");
  });
  it.each([["litres", "US gallons"], ["kg", "lb"], ["tonnes", "US short tons"], ["km", "miles"], ["passenger-km", "passenger-miles"], ["tonne-km", "US short ton-miles"], ["m²", "ft²"], ["kWh", "kWh"]])("chooses US input for %s", (unit, expected) => {
    expect(preferredActivityUnit(unit, "US")).toBe(expected);
    expect(preferredActivityUnit(unit, "GB")).toBe(unit);
  });
});

describe("guided US quantities and source guidance", () => {
  it("uses therms, US gallons, pounds, and passenger-miles without changing base questions", () => {
    const all = SCOPE_STEPS.flatMap(step => step.questions);
    const expected: Record<string, string> = { natural_gas: "US therms", fleet_diesel: "US gallons", fleet_petrol: "US gallons", refrigerant: "lb", air_travel: "passenger-miles", waste: "lb", electricity: "kWh", purchased_goods: "USD" };
    for (const q of all) {
      const us = questionForCountry(q, "US");
      if (expected[q.key]) expect(us.unit).toBe(expected[q.key]);
      expect(us.defaultFactor * convertActivity(10, q.unit, us.unit)).toBeCloseTo(q.defaultFactor * 10, 8);
      expect(questionForCountry(q, "GB").unit).toBe(q.unit);
    }
    expect(all.find(q => q.key === "fleet_diesel")!.unit).toBe("litres");
  });
  it("matches diesel and gasoline separately instead of sharing a category result", () => {
    const diesel = SCOPE_STEPS[0].questions.find(q => q.key === "fleet_diesel")!;
    const petrol = SCOPE_STEPS[0].questions.find(q => q.key === "fleet_petrol")!;
    expect(factorSearchQuery(diesel, "US")).toContain("activity=diesel");
    expect(factorSearchQuery(petrol, "US")).toContain("activity=petrol%2Cgasoline");
  });
  it("prefills only compatible known units and unambiguous fuel descriptions", () => {
    const diesel = questionForCountry(SCOPE_STEPS[0].questions[1], "US");
    const petrol = questionForCountry(SCOPE_STEPS[0].questions[2], "US");
    const rows = [{ scopeCategory: "mobile_combustion", activityData: 37.85411784, activityUnit: "litres", description: "Diesel purchase" }];
    expect(Number(prefillQuestionQuantity(diesel, rows))).toBeCloseTo(10);
    expect(prefillQuestionQuantity(petrol, rows)).toBeNull();
    expect(prefillQuestionQuantity(diesel, [{ ...rows[0], activityUnit: undefined }])).toBeNull();
  });
  it("localizes Scope 3 collection units and keeps equivalent estimate math", () => {
    for (const original of SCOPE3_CATEGORIES) {
      const us = scope3ForCountry(original, "US");
      if (original.defaultFactor != null) expect(us.defaultFactor! * convertActivity(100, original.unit, us.unit)).toBeCloseTo(original.defaultFactor * 100, 7);
    }
  });
});

describe("saved US entries, verification and imports", () => {
  const factor = { co2Factor: 2, ch4Factor: 0, n2oFactor: 0, co2eFactor: 2.5, activityType: "Diesel", unit: "kgCO2e/litre", source: "Test source", sourceYear: "2026" };
  it("converts the quantity for the published factor, without changing that factor", () => {
    const result = calculateWithEmissionFactor(10, "US gallons", factor);
    expect(result.co2e_kg).toBeCloseTo(94.6352946);
    expect(result.calcMethod).toContain("37.85411784");
    expect(result.calcMethod).toContain("10 US gallons");
    expect(factor.co2eFactor).toBe(2.5);
    expect(aggregateByScope([{ scope: 1, totalCo2e: result.co2e_kg }]).grandTotal).toBeCloseTo(94.6352946);
  });
  it("checks converted library calculations instead of incorrectly flagging US data", () => {
    const result = calculateWithEmissionFactor(10, "US gallons", factor);
    const entry = { id: "entry", scope: 1, scopeCategory: "mobile_combustion", description: "Diesel", activityData: 10, activityUnit: "US gallons", emissionFactorId: "factor", totalCo2e: result.co2e_kg, factorSnapshot: result.factorSnapshot } as any;
    const verified = verifyEntry(entry, { factor: { ...factor, scope: 1 } });
    expect(verified.checks.find(c => c.id === "calculation")!.status).toBe("pass");
    expect(verifyEntry({ ...entry, activityUnit: "miles" }, { factor: { ...factor, scope: 1 } }).checks.find(c => c.id === "calculation")!.status).toBe("fail");
  });
  it("converts PDF input and inline-factor bases together and preserves source quantities", () => {
    const original = { activityData: 100, activityUnit: "litres", customEmissionFactor: 2.5, totalCo2e: 250 };
    const us = importedActivityForCountry(original, "US");
    expect(us.activityUnit).toBe("US gallons");
    expect(us.activityData * us.customEmissionFactor!).toBeCloseTo(250);
    expect(us.totalCo2e).toBe(250);
    expect(us.notes).toContain("Source quantity: 100 litres");
    expect(importedActivityForCountry(us, "US")).toBe(us);
    const back = importedActivityForCountry({ ...us, activityUnit: us.activityUnit }, "GB");
    expect(back.activityData * back.customEmissionFactor!).toBeCloseTo(250);
    expect(original.activityUnit).toBe("litres");
  });
});
