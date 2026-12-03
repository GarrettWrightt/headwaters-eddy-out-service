/**
 * Unit tests for server/ghg-report-generator.ts.
 *
 * generateGHGReport returns a .docx Buffer; we round-trip the buffer through
 * docx's own zip layout (which is just a ZIP file starting with "PK") to
 * confirm the document was actually written. We exercise the major branches
 * of the generator: with and without baseline, targets, audit log, data
 * quality, scope2 method variants, and a missing logo path.
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { generateGHGReport, type ReportData } from "../../server/ghg-report-generator";

it("includes recorded exclusions and their rationale without treating decisions as compliance", async () => {
  const data = baseData();
  data.project.inventoryBoundary = {
    "scope:3": { status: "excluded", reason: "Supplier evidence is unavailable", updatedBy: "editor", updatedAt: "2026-11-24" },
    "category:1:fugitive_emissions": { status: "not_relevant", reason: "No refrigerant equipment", updatedBy: "editor", updatedAt: "2026-11-24" },
  };
  const before = structuredClone(data.totals);
  const zip = await JSZip.loadAsync(await generateGHGReport(data));
  const xml = await zip.file("word/document.xml")!.async("string");
  expect(xml).toContain("Intentionally excluded");
  expect(xml).toContain("Supplier evidence is unavailable");
  expect(xml).toContain("No refrigerant equipment");
  expect(xml).toContain("not automatic compliance or assurance");
  expect(xml).toContain("All recorded entries remain");
  expect(data.totals).toEqual(before);
});

function baseData(): ReportData {
  return {
    company: {
      name: "Acme Corp",
      industry: "Manufacturing",
      country: "US",
      reportingYear: 2024,
      contactName: "Jane Doe",
      contactEmail: "jane@acme.example",
    },
    project: {
      name: "Carbon 2024",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: 2022,
      methodology: "GHG Protocol",
      notes: "Annual inventory",
    },
    emissions: {
      scope1: [
        { scopeCategory: "stationary_combustion", description: "Boiler", totalCo2e: 1500 },
        { scope_category: "mobile_combustion", description: "Fleet", total_co2e: 800 },
      ],
      scope2: [
        { scopeCategory: "purchased_electricity", description: "Grid", totalCo2e: 3200 },
      ],
      scope3: [
        { scopeCategory: "business_travel", description: "Air", totalCo2e: 450 },
        { scopeCategory: "employee_commute", description: "Cars", totalCo2e: 120 },
      ],
    },
    totals: {
      scope1Total: 2300,
      scope2Total: 3200,
      scope3Total: 570,
      grandTotal: 6070,
    },
    emissionFactors: [
      { source: "EPA eGRID", count: 12, year: 2023, coverage: "US grid" },
      { source: "DEFRA", count: 5, year: 2024, coverage: "UK travel" },
    ],
    auditLog: [
      { timestamp: "2024-12-01T10:00:00Z", action: "create_entry", entityType: "emission_entry", entityId: "e1", userId: "u1", notes: "Added boiler" },
      { timestamp: "2024-12-02T10:00:00Z", action: "verify_entry", entity_type: "emission_entry", entity_id: "e2", user_id: "u2" },
    ],
    preparedBy: {
      name: "Eddy Out",
      title: "Lead Analyst",
      organization: "Eddy Out Sustainability Consulting",
      date: "2025-01-15",
    },
    reportTitle: "Greenhouse Gas Emissions Report",
  };
}

function isZip(buf: Buffer): boolean {
  return buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

describe("generateGHGReport", () => {
  it("produces a .docx Buffer for the standard scenario", async () => {
    const buf = await generateGHGReport(baseData());
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(isZip(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(2000);
  });

  it("includes baseline comparison when baseline data is provided", async () => {
    const data = baseData();
    data.baseline = { scope1Total: 2500, scope2Total: 3500, scope3Total: 700, grandTotal: 6700 };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("includes targets section when reduction targets are provided", async () => {
    const data = baseData();
    data.targets = {
      targetYear: 2030,
      baselineYear: 2022,
      baselineEmissions: 8000,
      targetReductionPct: 50,
      methodology: "SBTi",
    };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("supports scope2 market method", async () => {
    const data = baseData();
    data.scope2Method = "market";
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("supports scope2 dual-reporting (both methods)", async () => {
    const data = baseData();
    data.scope2Method = "both";
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("includes data quality section when provided", async () => {
    const data = baseData();
    data.dataQuality = {
      verifiedPct: 80,
      estimatedPct: 20,
      gaps: "Some scope 3 categories estimated",
    };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("generates an unbranded report when no logo is configured", async () => {
    const data = baseData();
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("handles empty emissions arrays without crashing", async () => {
    const data: ReportData = {
      company: { name: "Empty Co" },
      project: { reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31" },
      emissions: { scope1: [], scope2: [], scope3: [] },
      totals: { scope1Total: 0, scope2Total: 0, scope3Total: 0, grandTotal: 0 },
    };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("handles entries with snake_case field aliases", async () => {
    const data: ReportData = {
      company: { name: "Snake Co", reportingYear: 2024 },
      project: {},
      emissions: {
        scope1: [{ scope_category: "fugitive", total_co2e: 100 }],
        scope2: [],
        scope3: [],
      },
      totals: { scope1Total: 100, scope2Total: 0, scope3Total: 0, grandTotal: 100 },
    };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("includes a baseline-only path with all-zero current emissions", async () => {
    const data = baseData();
    data.totals = { scope1Total: 0, scope2Total: 0, scope3Total: 0, grandTotal: 0 };
    data.baseline = { scope1Total: 100, scope2Total: 200, scope3Total: 300, grandTotal: 600 };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  it("falls back to a default report year when none is provided", async () => {
    const data: ReportData = {
      company: {},
      project: {},
      emissions: { scope1: [], scope2: [], scope3: [] },
      totals: { scope1Total: 0, scope2Total: 0, scope3Total: 0, grandTotal: 0 },
    };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
  });

  // formatEmissions has three branches: <1k (kgCO2e), <1M (tCO2e), and >=1M
  // (ktCO2e). Standard scenarios above cover the first two; large totals here
  // exercise the kt branch on grand total, baseline diff, scope subtotals, and
  // the target-derived "must reduce to" sentence.
  it("formats very large emissions in ktCO2e (>=1,000,000 kg)", async () => {
    const data = baseData();
    data.totals = {
      scope1Total: 5_000_000,
      scope2Total: 7_000_000,
      scope3Total: 3_000_000,
      grandTotal: 15_000_000,
    };
    data.baseline = { scope1Total: 4_000_000, scope2Total: 6_000_000, scope3Total: 2_500_000, grandTotal: 12_500_000 };
    data.targets = { targetYear: 2030, baselineYear: 2022, baselineEmissions: 20_000_000, targetReductionPct: 50, methodology: "SBTi" };
    const buf = await generateGHGReport(data);
    expect(isZip(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(2000);
  });

  it("embeds supplied PNG bytes on the cover and in the header", async () => {
    // 1x1 transparent PNG (valid magic bytes + minimal IHDR/IDAT/IEND chunks)
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
      0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xfa, 0xcf, 0xc0, 0x00,
      0x00, 0x00, 0x05, 0x00, 0x01, 0x77, 0xb6, 0xab, 0x9c, 0x00, 0x00, 0x00,
      0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
    const data = baseData();
    data.logoImage = { data: png, type: "png" };
    const zip = await JSZip.loadAsync(await generateGHGReport(data));
    const media = Object.keys(zip.files).filter(name => name.startsWith("word/media/") && !zip.files[name].dir);
    expect(media.length).toBeGreaterThan(0);
    expect(await zip.files[media[0]].async("nodebuffer")).toEqual(png);
    expect(await zip.file("word/document.xml")!.async("string")).toContain("<w:drawing>");
    const header = Object.keys(zip.files).find(name => /^word\/header\d+\.xml$/.test(name))!;
    expect(await zip.file(header)!.async("string")).toContain("<w:drawing>");
  });

  it.each(["jpg", "gif", "bmp"] as const)("embeds %s bytes without local files", async (type) => {
    const data = baseData();
    data.logoImage = { data: Buffer.from("image fixture"), type };
    expect(isZip(await generateGHGReport(data))).toBe(true);
  });
});

describe("white-label branding", () => {
  async function allXml(buf: Buffer) {
    const zip = await JSZip.loadAsync(buf);
    const parts = await Promise.all(Object.keys(zip.files).filter((n) => n.endsWith(".xml")).map((n) => zip.file(n)!.async("string")));
    return parts.join("\n");
  }

  it("applies the accent colour and removes the platform name", async () => {
    const data = { ...baseData(), auditLog: [{ timestamp: "2024-02-01", action: "create", entityType: "entry", notes: "x" }], preparedBy: { name: "Pat Lee", organization: "Summit Climate" }, brand: { accentColor: "#AA3366", whiteLabel: true } };
    const xml = await allXml(await generateGHGReport(data));
    expect(xml).toContain("AA3366");
    expect(xml).not.toContain("0D9488");
    expect(xml).not.toMatch(/Headwaters/);
    expect(xml).toContain("Summit Climate");
    expect(xml).not.toContain("Eddy Out");
  });

  it("keeps default colours and attribution without branding, and does not leak a previous brand", async () => {
    await generateGHGReport({ ...baseData(), brand: { accentColor: "#AA3366" } });
    const xml = await allXml(await generateGHGReport(baseData()));
    expect(xml).toContain("0D9488");
    expect(xml).not.toContain("AA3366");
    expect(xml).toContain("Generated by Headwaters Carbon Accounting");
  });

  it("ignores an invalid colour", async () => {
    const xml = await allXml(await generateGHGReport({ ...baseData(), brand: { accentColor: "red" } }));
    expect(xml).toContain("0D9488");
  });
});
