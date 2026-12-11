import { describe, it, expect } from "vitest";
import type { InventoryBoundary } from "@shared/inventory-boundary";
import { boundaryHasDecisions, guidedCategoryInScope } from "../../client/src/lib/guided-rightsize";

const b = (entries: Record<string, string>): InventoryBoundary =>
  Object.fromEntries(Object.entries(entries).map(([k, status]) => [k, { status, reason: "x" }])) as InventoryBoundary;

describe("boundaryHasDecisions", () => {
  it("is false for an empty, missing or null boundary", () => {
    expect(boundaryHasDecisions(null)).toBe(false);
    expect(boundaryHasDecisions(undefined)).toBe(false);
    expect(boundaryHasDecisions({})).toBe(false);
  });
  it("is true once any decision is recorded", () => {
    expect(boundaryHasDecisions(b({ "scope:1": "applicable" }))).toBe(true);
    expect(boundaryHasDecisions(b({ "category:3:cat5_waste": "not_relevant" }))).toBe(true);
  });
});

describe("guidedCategoryInScope right-sizes from the boundary", () => {
  it("keeps a question that has no decision yet", () => {
    expect(guidedCategoryInScope(null, 1, "stationary_combustion")).toBe(true);
    expect(guidedCategoryInScope(b({ "scope:2": "applicable" }), 1, "stationary_combustion")).toBe(true);
  });
  it("keeps applicable and awaiting-assessment categories", () => {
    expect(guidedCategoryInScope(b({ "category:1:mobile_combustion": "applicable" }), 1, "mobile_combustion")).toBe(true);
    expect(guidedCategoryInScope(b({ "category:1:mobile_combustion": "awaiting_assessment" }), 1, "mobile_combustion")).toBe(true);
  });
  it("drops an excluded or not-relevant category", () => {
    expect(guidedCategoryInScope(b({ "category:1:fugitive_emissions": "excluded" }), 1, "fugitive_emissions")).toBe(false);
    expect(guidedCategoryInScope(b({ "category:3:cat5_waste": "not_relevant" }), 3, "cat5_waste")).toBe(false);
  });
  it("falls back to the scope decision when the category is undecided", () => {
    expect(guidedCategoryInScope(b({ "scope:3": "not_relevant" }), 3, "cat1_purchased_goods")).toBe(false);
    expect(guidedCategoryInScope(b({ "scope:1": "applicable" }), 1, "stationary_combustion")).toBe(true);
  });
  it("lets a category decision override a broader scope decision", () => {
    const boundary = b({ "scope:3": "not_relevant", "category:3:cat6_business_travel": "applicable" });
    expect(guidedCategoryInScope(boundary, 3, "cat6_business_travel")).toBe(true);
    expect(guidedCategoryInScope(boundary, 3, "cat5_waste")).toBe(false);
  });
  it("maps the guided commuting category onto the boundary's cat7_commuting key", () => {
    expect(guidedCategoryInScope(b({ "category:3:cat7_commuting": "not_relevant" }), 3, "cat7_employee_commuting")).toBe(false);
    expect(guidedCategoryInScope(b({ "category:3:cat7_commuting": "applicable" }), 3, "cat7_employee_commuting")).toBe(true);
  });
});
