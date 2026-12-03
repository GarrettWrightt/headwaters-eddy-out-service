import { describe, it, expect } from "vitest";
import { allocateSupplierEmissions, supplierResponseSchema } from "../../shared/supplier-data";

const base = { companyName: "Acme Steel", reportingYear: 2025 };

describe("supplier responses", () => {
  it("requires either an allocation or totals with revenue", () => {
    expect(supplierResponseSchema.safeParse(base).success).toBe(false);
    expect(supplierResponseSchema.safeParse({ ...base, allocatedTco2e: 12 }).success).toBe(true);
    expect(supplierResponseSchema.safeParse({ ...base, scope1Tco2e: 100, scope2MarketTco2e: 50 }).success).toBe(false);
    expect(supplierResponseSchema.safeParse({ ...base, scope1Tco2e: 100, scope2MarketTco2e: 50, revenue: 1e6 }).success).toBe(true);
  });

  it("uses the supplier's own allocation when given", () => {
    const r = supplierResponseSchema.parse({ ...base, allocatedTco2e: 12.5, thirdPartyVerified: true });
    const a = allocateSupplierEmissions(r, 50_000);
    expect(a).toMatchObject({ tco2e: 12.5, method: "supplier_allocated" });
    expect(a.warnings).toHaveLength(0);
  });

  it("allocates Scope 1 + market Scope 2 + Scope 3 by revenue share", () => {
    const r = supplierResponseSchema.parse({ ...base, scope1Tco2e: 800, scope2LocationTco2e: 300, scope2MarketTco2e: 200, scope3Tco2e: 1000, revenue: 10_000_000 });
    const a = allocateSupplierEmissions(r, 100_000);
    expect(a.method).toBe("revenue_share");
    expect(a.tco2e).toBeCloseTo(20); // 2,000 × 1%
    expect(a.includesScope3).toBe(true);
    expect(a.warnings).toContain("Figures are not third-party verified.");
  });

  it("refuses to allocate across currencies or without spend", () => {
    const r = supplierResponseSchema.parse({ ...base, scope1Tco2e: 10, scope2LocationTco2e: 5, revenue: 1e6, revenueCurrency: "eur" });
    expect(allocateSupplierEmissions(r, 1000, "USD").tco2e).toBeNull();
    expect(allocateSupplierEmissions(r, 1000, "EUR").tco2e).toBeCloseTo(0.015);
    expect(allocateSupplierEmissions(r, 1000, "EUR").warnings.join(" ")).toMatch(/location-based/);
    expect(allocateSupplierEmissions(r, null, "EUR").method).toBe("none");
  });
});

import { normalizeSupplierName } from "../../shared/supplier-data";
describe("supplier name matching", () => {
  it("matches the same company across punctuation and legal suffixes", () => {
    expect(normalizeSupplierName("Acme Steel, Inc.")).toBe("acme steel");
    expect(normalizeSupplierName("ACME  STEEL LLC")).toBe("acme steel");
    expect(normalizeSupplierName("Acme Steel Co.")).toBe("acme steel");
    expect(normalizeSupplierName("Globex Corporation")).toBe("globex");
    expect(normalizeSupplierName("")).toBe("");
  });
});

import { normalizeDomain } from "../../shared/supplier-data";
describe("domain matching", () => {
  it("normalizes domains and derives them from emails", () => {
    expect(normalizeDomain("https://www.Acme.com/about")).toBe("acme.com");
    expect(normalizeDomain("cfo@acme.com")).toBe("acme.com");
    expect(normalizeDomain("ACME.CO.UK")).toBe("acme.co.uk");
    expect(normalizeDomain("not a domain")).toBe("");
    expect(normalizeDomain("")).toBe("");
  });
});
