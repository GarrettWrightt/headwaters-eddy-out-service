import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generateDisclosurePdf, pdfSafe } from "../../server/disclosure-pdf";
import { buildDisclosures, summarizeInventory } from "../../shared/disclosure";
import type { EmissionEntry, Project } from "../../shared/schema";

const entry = (over: Partial<EmissionEntry>): EmissionEntry => ({
  id: Math.random().toString(36), projectId: "p", scope: 2, scopeCategory: "purchased_electricity", description: "Grid",
  activityData: 100000, activityUnit: "kWh", emissionFactorId: "f", customEmissionFactor: null, customFactorSource: null,
  co2Emissions: 40000, ch4Emissions: 2, n2oEmissions: 1, totalCo2e: 40000, percentageSplit: null, splitNotes: null, cost: null,
  costCurrency: "USD", dataQuality: "measured", evidenceReference: null, notes: null, calculationMethod: null,
  factorSnapshot: { source: "EPA eGRID", year: "2023" } as any, verificationStatus: "unverified", verifiedBy: null, verifiedAt: null,
  methodologyReference: null, gwpSource: "AR6", uncertaintyPct: null, createdAt: null, updatedAt: null, ...over,
});
const project = { id: "p", organizationId: "o", clientId: "c", name: "FY2026", reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31",
  baselineYear: "2024", country: "US", stateProvince: "MT", revenue: 5_000_000, revenueCurrency: "USD", employeeCount: 25,
  consolidationApproach: "operational_control", inventoryBoundary: {} } as unknown as Project;

describe("disclosure PDF", () => {
  it("maps symbols the built-in fonts cannot encode", () => {
    expect(pdfSafe("tCO₂e ≈ 5 → ok ✓")).toBe("tCO2e ~ 5 -> ok Yes");
    expect(pdfSafe("Café — 50%")).toBe("Café — 50%");
    expect(pdfSafe("emoji 🌍 gone")).toBe("emoji  gone");
  });

  it("renders one framework or all of them as a valid, paginated PDF", async () => {
    const entries = [entry({}), entry({ scope: 1, scopeCategory: "stationary_combustion", description: "Gas ₂ boiler", totalCo2e: 12000 }), entry({ scope: 3, scopeCategory: "cat6_business_travel", description: "Flights", totalCo2e: 3000 })];
    const summary = summarizeInventory(project, entries, [], { score: 1.8 }, "Montana, United States");
    const frameworks = buildDisclosures(summary);
    const base = { summary, inventoryName: "FY2026", clientName: "Acme", quality: { score: 1.8, grade: "Good" }, boundaryLines: ["No explicit decisions."], signedOffAt: null, brand: { name: "Summit Climate", color: "#AA3366", whiteLabel: true } };
    const one = await generateDisclosurePdf({ ...base, frameworks: [frameworks[0]] });
    expect(Buffer.from(one.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(one);
    expect(doc.getTitle()).toContain(frameworks[0].name);
    expect(doc.getCreator()).toBe("Summit Climate");
    const all = await PDFDocument.load(await generateDisclosurePdf({ ...base, frameworks }));
    expect(all.getPageCount()).toBeGreaterThan(doc.getPageCount());
  });
});
