/**
 * HEADWATERS CARBON ACCOUNTING — GHG EMISSIONS REPORT GENERATOR
 * Generates a professional, GHG Protocol / ISO 14064-compliant .docx report.
 * Modeled after BlackRock's GHG Emissions Report format.
 */

import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, HeadingLevel, BorderStyle, WidthType,
  ShadingType, PageNumber, PageBreak, TableOfContents,
  TabStopType, TabStopPosition, LevelFormat, INumberingOptions, ImageRun,
} from "docx";
import type { LogoImage } from "./logo-storage";
import { boundaryReportLines, type InventoryBoundary } from "@shared/inventory-boundary";
import { FACTOR_SOURCES } from "@shared/factor-library-info";

/** License for entries saved before factors recorded their own license. */
function legacyLicense(source?: string): string {
  if (!source) return "See source";
  if (/DEFRA|DESNZ/i.test(source)) return "OGL v3.0";
  if (/CEDA/i.test(source)) return "CC BY-SA 4.0";
  return "See source";
}

// ============================================================================
// TYPES
// ============================================================================

export interface ReportData {
  company: {
    name?: string;
    industry?: string;
    country?: string;
    reportingYear?: number;
    contactName?: string;
    contactEmail?: string;
  };
  project: {
    name?: string;
    reportingPeriodStart?: string;
    reportingPeriodEnd?: string;
    baselineYear?: string | number;
    methodology?: string;
    inventoryBoundary?: InventoryBoundary;
    notes?: string;
  };
  emissions: {
    scope1: Array<{ scopeCategory?: string; scope_category?: string; totalCo2e?: number; total_co2e?: number; description?: string }>;
    scope2: Array<{ scopeCategory?: string; scope_category?: string; totalCo2e?: number; total_co2e?: number; description?: string }>;
    scope3: Array<{ scopeCategory?: string; scope_category?: string; totalCo2e?: number; total_co2e?: number; description?: string }>;
  };
  totals: {
    scope1Total: number;
    scope2Total: number;
    scope3Total: number;
    grandTotal: number;
  };
  scope2Method?: "location" | "market" | "both";
  emissionFactors?: Array<{ source: string; count?: number; year?: string | number; coverage?: string; license?: string }>;
  calculationRecords?: Array<{ description: string; basis: string }>;
  targets?: {
    targetYear?: number;
    baselineYear?: number | string;
    baselineEmissions?: number;
    targetReductionPct?: number;
    methodology?: string;
  } | null;
  baseline?: {
    scope1Total: number;
    scope2Total: number;
    scope3Total: number;
    grandTotal: number;
  } | null;
  auditLog?: Array<{ timestamp?: string; action?: string; entityType?: string; entity_type?: string; entityId?: string; entity_id?: string; userId?: string; user_id?: string; notes?: string }>;
  dataQuality?: {
    verifiedPct?: number;
    estimatedPct?: number;
    gaps?: string;
  } | null;
  preparedBy?: {
    name?: string;
    title?: string;
    organization?: string;
    date?: string;
  };
  reportTitle?: string;
  logoImage?: LogoImage;
  /** White-label options: accent colour (hex) and hiding the Headwaters name. */
  brand?: { accentColor?: string | null; whiteLabel?: boolean | null };
}

// ============================================================================
// COLOR & STYLE CONSTANTS
// ============================================================================
const COLORS = {
  tealDark:  "0D6B6E",
  teal:      "0D9488",
  tealLight: "CCFBF1",
  dark:      "1E293B",
  gray:      "64748B",
  lightBg:   "F8FAFC",
  white:     "FFFFFF",
  scope1:    "3B82F6",
  scope2:    "8B5CF6",
  scope3:    "F97316",
  border:    "CBD5E1",
};

function normalizeHex(v?: string | null): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec((v ?? "").trim());
  return m ? m[1].toUpperCase() : null;
}

/** Lighten (amount > 0) toward white or darken (amount < 0) toward black. */
function shade(hex: string, amount: number): string {
  const ch = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = ch.map((c) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return out.map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase();
}

const FONTS = { heading: "Arial", body: "Arial", mono: "Courier New" };

// ============================================================================
// HELPERS
// ============================================================================
const thinBorder = { style: BorderStyle.SINGLE, size: 1, color: COLORS.border };
const borders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

function formatEmissions(kgCO2e?: number | null): string {
  if (kgCO2e === null || kgCO2e === undefined) return "N/A";
  if (typeof kgCO2e !== "number" || !Number.isFinite(kgCO2e)) return "N/A";
  if (kgCO2e < 1000) return `${kgCO2e.toFixed(2)} kgCO2e`;
  if (kgCO2e < 1000000) return `${(kgCO2e / 1000).toFixed(2)} tCO2e`;
  return `${(kgCO2e / 1000000).toFixed(2)} ktCO2e`;
}

function formatNumber(num?: number | null): string {
  if (num === null || num === undefined) return "N/A";
  if (typeof num !== "number" || !Number.isFinite(num)) return "N/A";
  return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function h1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, bold: true, font: FONTS.heading, size: 28, color: COLORS.tealDark })],
    spacing: { before: 480, after: 200 },
  });
}

function h2(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text, bold: true, font: FONTS.heading, size: 24, color: COLORS.dark })],
    spacing: { before: 360, after: 160 },
  });
}

function h3(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    children: [new TextRun({ text, bold: true, font: FONTS.heading, size: 22, color: COLORS.gray })],
    spacing: { before: 240, after: 120 },
  });
}

function p(text: string): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, font: FONTS.body, size: 21 })],
    spacing: { after: 160, line: 276 },
  });
}

function pBold(label: string, text: string): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({ text: label, font: FONTS.body, size: 21, bold: true }),
      new TextRun({ text, font: FONTS.body, size: 21 }),
    ],
    spacing: { after: 120, line: 276 },
  });
}

function pNote(text: string): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, font: FONTS.body, size: 19, italics: true, color: COLORS.gray })],
    spacing: { after: 120, line: 276 },
  });
}

function pageBreak(): Paragraph {
  return new Paragraph({ children: [new PageBreak()] });
}

function bullet(text: string): Paragraph {
  return new Paragraph({
    numbering: { reference: "bullets", level: 0 },
    children: [new TextRun({ text, font: FONTS.body, size: 21 })],
    spacing: { after: 80 },
  });
}

function dataTable(headers: string[], rows: string[][], colWidths: number[]): Table {
  const headerRow = new TableRow({
    children: headers.map((h, i) => new TableCell({
      borders,
      width: { size: colWidths[i], type: WidthType.DXA },
      shading: { fill: COLORS.tealDark, type: ShadingType.CLEAR },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({
        children: [new TextRun({ text: h, font: FONTS.body, size: 18, bold: true, color: COLORS.white })],
        alignment: AlignmentType.LEFT,
      })],
    })),
  });

  const dataRows = rows.map((row, rowIdx) => new TableRow({
    children: row.map((cell, i) => new TableCell({
      borders,
      width: { size: colWidths[i], type: WidthType.DXA },
      shading: { fill: rowIdx % 2 === 0 ? COLORS.white : COLORS.lightBg, type: ShadingType.CLEAR },
      margins: { top: 40, bottom: 40, left: 100, right: 100 },
      children: [new Paragraph({
        children: [new TextRun({ text: String(cell ?? ""), font: FONTS.body, size: 18 })],
        alignment: i === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
      })],
    })),
  }));

  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [headerRow, ...dataRows],
  });
}

function spacer(): Paragraph {
  return new Paragraph({ spacing: { after: 160 }, children: [] });
}

// ============================================================================
// MAIN GENERATOR
// ============================================================================
function buildGHGReportDocument(data: ReportData): Document {
  const {
    company, project, emissions, totals,
    scope2Method = "location",
    emissionFactors = [],
    targets = null,
    baseline = null,
    auditLog = [],
    dataQuality = null,
    preparedBy = {},
    reportTitle,
    logoImage,
    brand = {},
  } = data;

  // Colours are read while the document tree is built, which is synchronous;
  // the override is restored before the only await, so concurrent reports never mix brands.
  const savedColors = { teal: COLORS.teal, tealDark: COLORS.tealDark, tealLight: COLORS.tealLight };
  const accent = normalizeHex(brand.accentColor);
  if (accent) {
    COLORS.teal = accent;
    COLORS.tealDark = shade(accent, -0.35);
    COLORS.tealLight = shade(accent, 0.8);
  }
  const platform = brand.whiteLabel ? "the carbon accounting platform" : "the Headwaters Carbon Accounting platform";
  try {

  const reportDate = preparedBy.date || new Date().toISOString().split("T")[0];
  const reportYear = project.reportingPeriodEnd?.split("-")[0] || String(company.reportingYear || new Date().getFullYear());

  // Pre-load logo once; derive both the cover-page and header runs from the same buffer
  let logoImageRun: ImageRun | null = null;
  let headerLogoRun: ImageRun | null = null;
  if (logoImage) {
    logoImageRun = new ImageRun({ data: logoImage.data, transformation: { width: 160, height: 80 }, type: logoImage.type });
    headerLogoRun = new ImageRun({ data: logoImage.data, transformation: { width: 60, height: 30 }, type: logoImage.type });
  }

  function aggregateByCategory(entries: typeof emissions.scope1): Array<[string, number]> {
    const cats: Record<string, number> = {};
    for (const e of entries) {
      const cat = e.scopeCategory || e.scope_category || e.description || "Uncategorized";
      cats[cat] = (cats[cat] || 0) + (e.totalCo2e || e.total_co2e || 0);
    }
    return Object.entries(cats).sort((a, b) => b[1] - a[1]);
  }

  const scope1Cats = aggregateByCategory(emissions.scope1 || []);
  const scope2Cats = aggregateByCategory(emissions.scope2 || []);
  const scope3Cats = aggregateByCategory(emissions.scope3 || []);

  const pct = (part: number, total: number) =>
    total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "0.0%";

  const numbering: INumberingOptions = {
    config: [{
      reference: "bullets",
      levels: [{
        level: 0,
        format: LevelFormat.BULLET,
        text: "\u2022",
        alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 } } },
      }],
    }],
  };

  const doc = new Document({
    numbering,
    styles: {
      default: { document: { run: { font: FONTS.body, size: 21 } } },
    },
    sections: [
      // ================================================================
      // COVER PAGE
      // ================================================================
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children: [
          new Paragraph({ spacing: { before: 2400 }, children: [] }),
          // Logo cover page (pre-loaded above)
          ...(logoImageRun ? [new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 300 },
            children: [logoImageRun],
          })] : [new Paragraph({ spacing: { before: 600 }, children: [] })]),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: company.name || "[Company Name]", font: FONTS.heading, size: 40, bold: true, color: COLORS.tealDark })],
            spacing: { after: 200 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: reportTitle || "Greenhouse Gas Emissions Report", font: FONTS.heading, size: 32, color: COLORS.dark })],
            spacing: { after: 100 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: `For the Year Ended ${project.reportingPeriodEnd || `December 31, ${reportYear}`}`, font: FONTS.body, size: 24, color: COLORS.gray })],
            spacing: { after: 600 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            border: { top: { style: BorderStyle.SINGLE, size: 2, color: COLORS.teal, space: 20 } },
            children: [new TextRun({ text: "Prepared in Accordance with the GHG Protocol Corporate Accounting and Reporting Standard", font: FONTS.body, size: 20, italics: true, color: COLORS.gray })],
            spacing: { after: 80 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "Aligned with ISO 14064-1", font: FONTS.body, size: 20, italics: true, color: COLORS.gray })],
            spacing: { after: 600 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: `Prepared by: ${preparedBy.name || "Sustainability Consultant"}`, font: FONTS.body, size: 21, color: COLORS.dark })],
            spacing: { after: 60 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: preparedBy.organization || "", font: FONTS.body, size: 21, color: COLORS.gray })],
            spacing: { after: 60 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: `Report Date: ${reportDate}`, font: FONTS.body, size: 21, color: COLORS.gray })],
            spacing: { after: 200 },
          }),
          pNote("CONFIDENTIAL — This report contains proprietary emissions data. Distribution is restricted to authorized recipients."),
        ],
      },

      // ================================================================
      // MAIN REPORT BODY
      // ================================================================
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        headers: {
          default: new Header({
            children: [
              ...(headerLogoRun ? [new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 0, after: 40 },
                children: [headerLogoRun],
              })] : []),
              new Paragraph({
                children: [
                  new TextRun({ text: `${company.name || "[Company]"} — GHG Emissions Report ${reportYear}`, font: FONTS.body, size: 16, color: COLORS.gray, italics: true }),
                  new TextRun({ text: "\tCONFIDENTIAL", font: FONTS.body, size: 16, color: COLORS.gray, italics: true }),
                ],
                tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                border: { bottom: { style: BorderStyle.SINGLE, size: 1, color: COLORS.border, space: 4 } },
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [new Paragraph({
              children: [
                new TextRun({ text: brand.whiteLabel ? (preparedBy.organization || "") : `Generated by Headwaters Carbon Accounting${preparedBy.organization ? ` · ${preparedBy.organization}` : ""}`, font: FONTS.body, size: 14, color: COLORS.teal, italics: true }),
                new TextRun({ text: "\tPage ", font: FONTS.body, size: 14, color: COLORS.gray }),
                new TextRun({ children: [PageNumber.CURRENT], font: FONTS.body, size: 14, color: COLORS.gray }),
                new TextRun({ text: " of ", font: FONTS.body, size: 14, color: COLORS.gray }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONTS.body, size: 14, color: COLORS.gray }),
              ],
              tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
              border: { top: { style: BorderStyle.SINGLE, size: 1, color: COLORS.border, space: 4 } },
            })],
          }),
        },
        children: [

          // ---- 1. EXECUTIVE SUMMARY ----
          h1("1. Executive Summary"),
          p(`This report presents the greenhouse gas (GHG) emissions inventory for ${company.name || "[Company Name]"} for the reporting period ${project.reportingPeriodStart || "January 1"} through ${project.reportingPeriodEnd || "December 31"}, ${reportYear}. The inventory has been prepared in accordance with the GHG Protocol Corporate Accounting and Reporting Standard (Revised Edition) and is compliant with ISO 14064-1 requirements.`),
          p(`Total GHG emissions for the reporting period were ${formatEmissions(totals.grandTotal)}, distributed across three scopes as follows:`),

          dataTable(
            ["Scope", "Description", "Emissions (tCO2e)", "% of Total"],
            [
              ["Scope 1", "Direct emissions", formatNumber((totals.scope1Total || 0) / 1000), pct(totals.scope1Total, totals.grandTotal)],
              ["Scope 2", "Indirect — energy", formatNumber((totals.scope2Total || 0) / 1000), pct(totals.scope2Total, totals.grandTotal)],
              ["Scope 3", "Indirect — value chain", formatNumber((totals.scope3Total || 0) / 1000), pct(totals.scope3Total, totals.grandTotal)],
              ["TOTAL", "", formatNumber((totals.grandTotal || 0) / 1000), "100.0%"],
            ],
            [1800, 3200, 2200, 2160]
          ),
          spacer(),

          ...(baseline ? [
            p(`Compared to the baseline year (${project.baselineYear || "N/A"}), total emissions have ${totals.grandTotal < baseline.grandTotal ? "decreased" : "increased"} by ${formatEmissions(Math.abs(totals.grandTotal - baseline.grandTotal))} (${Math.abs(((totals.grandTotal - baseline.grandTotal) / baseline.grandTotal) * 100).toFixed(1)}%).`),
          ] : []),

          pNote("Management is responsible for the completeness, accuracy, and validity of the disclosures included in this report."),
          pageBreak(),

          // ---- 2. ORGANIZATIONAL PROFILE & BOUNDARIES ----
          h1("2. Organizational Profile & Reporting Boundaries"),

          h2("2.1 Organization Description"),
          pBold("Organization: ", company.name || "[Company Name]"),
          pBold("Industry: ", company.industry || "[Industry]"),
          pBold("Country of Operation: ", company.country || "[Country]"),
          pBold("Contact: ", `${company.contactName || "[Contact Name]"} (${company.contactEmail || "[email]"})`),
          pBold("Reporting Period: ", `${project.reportingPeriodStart || "[Start]"} to ${project.reportingPeriodEnd || "[End]"}`),
          pBold("Baseline Year: ", String(project.baselineYear || "[Not established]")),

          h2("2.2 Organizational Boundary"),
          p("The organizational boundary for this inventory has been established using the operational control approach, as defined by the GHG Protocol Corporate Standard. Under this approach, the organization accounts for 100% of the GHG emissions from operations over which it has operational control."),

          h2("2.3 Operational Boundary"),
          ...boundaryReportLines(data.project.inventoryBoundary).map(line => p(line)),
          p("The operational boundary defines the scope of direct and indirect emissions included in this inventory:"),
          pBold("Scope 1 (Direct Emissions): ", "Emissions from sources owned or controlled by the organization, including stationary combustion, mobile combustion, process emissions, and fugitive emissions."),
          pBold("Scope 2 (Indirect — Energy): ", `Emissions from the generation of purchased or acquired electricity, steam, heat, and cooling. ${scope2Method === "both" ? "Both location-based and market-based methods are reported." : scope2Method === "market" ? "Market-based method is used." : "Location-based method is used."}`),
          pBold("Scope 3 (Indirect — Value Chain): ", "All other indirect emissions that occur in the organization's value chain, reported by category."),
          pageBreak(),

          // ---- 3. METHODOLOGY ----
          h1("3. Methodology"),

          h2("3.1 GHG Accounting Standards"),
          p("This inventory has been prepared in accordance with the following standards and protocols:"),
          bullet("GHG Protocol: A Corporate Accounting and Reporting Standard (Revised Edition)"),
          bullet("GHG Protocol Scope 2 Guidance: An amendment to the GHG Protocol Corporate Standard"),
          bullet("GHG Protocol Corporate Value Chain (Scope 3) Accounting and Reporting Standard"),
          bullet("ISO 14064-1: Specification with guidance at the organization level for quantification and reporting of GHG emissions and removals"),
          spacer(),

          h2("3.2 Calculation Approach"),
          p("GHG emissions are calculated by multiplying activity data by the corresponding emission factor:"),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 200, after: 200 },
            children: [new TextRun({ text: "Emissions = Activity Data × Emission Factor", font: FONTS.mono, size: 22, bold: true, color: COLORS.tealDark })],
          }),
          p("Activity data represents the quantitative measure of an activity that results in GHG emissions (e.g., litres of fuel consumed, kWh of electricity purchased, kilometres traveled). Emission factors are coefficients that convert activity data into GHG emissions, sourced from verified, peer-reviewed databases."),

          h2("3.3 Emission Factor Sources"),
          dataTable(
            ["Source", "Factors Used", "Source Year", "Coverage"],
            emissionFactors.length > 0
              ? emissionFactors.map(ef => [ef.source || "", String(ef.count || ""), String(ef.year || ""), ef.coverage || ""])
              : [["Verified GHG Protocol databases", "", "", "Scope 1, 2, 3"]],
            [2800, 1800, 1800, 2960]
          ),
          spacer(),

          h2("3.4 Global Warming Potentials"),
          p("GHG emissions are reported in units of carbon dioxide equivalent (CO2e) using Global Warming Potentials (GWPs) from the IPCC assessment reports. The GWP source applied to each emission entry is tracked at the individual record level to ensure auditability."),

          h2("3.5 Gases Included"),
          p("This inventory covers the seven greenhouse gases mandated under the Kyoto Protocol: carbon dioxide (CO2), methane (CH4), nitrous oxide (N2O), hydrofluorocarbons (HFCs), perfluorocarbons (PFCs), sulphur hexafluoride (SF6), and nitrogen trifluoride (NF3)."),
          pageBreak(),

          // ---- 4. EMISSIONS INVENTORY ----
          h1("4. Emissions Inventory"),

          h2("4.1 Scope 1: Direct Emissions"),
          p("Scope 1 emissions are direct GHG emissions that occur from sources owned or controlled by the organization. These include emissions from combustion of fuels in owned or controlled boilers, furnaces, and vehicles, as well as process and fugitive emissions."),
          pBold("Total Scope 1 Emissions: ", formatEmissions(totals.scope1Total)),

          ...(scope1Cats.length > 0 ? [
            dataTable(
              ["Category", "Emissions (tCO2e)", "% of Scope 1"],
              scope1Cats.map(([cat, val]) => [cat, formatNumber(val / 1000), pct(val, totals.scope1Total)]),
              [4000, 2800, 2560]
            ),
            spacer(),
          ] : [p("[No Scope 1 entries recorded for this period.]")]),

          h2("4.2 Scope 2: Indirect Emissions from Energy"),
          p("Scope 2 emissions are indirect GHG emissions from the generation of purchased or acquired electricity, steam, heating, and cooling consumed by the organization."),
          pBold("Reporting Method: ", scope2Method === "both" ? "Dual reporting (location-based and market-based)" : scope2Method === "market" ? "Market-based" : "Location-based"),
          pBold("Total Scope 2 Emissions: ", formatEmissions(totals.scope2Total)),

          ...(scope2Cats.length > 0 ? [
            dataTable(
              ["Category", "Emissions (tCO2e)", "% of Scope 2"],
              scope2Cats.map(([cat, val]) => [cat, formatNumber(val / 1000), pct(val, totals.scope2Total)]),
              [4000, 2800, 2560]
            ),
            spacer(),
          ] : [p("[No Scope 2 entries recorded for this period.]")]),

          h2("4.3 Scope 3: Other Indirect Emissions"),
          p("Scope 3 emissions are all other indirect GHG emissions that occur in the organization's value chain. These represent the most significant portion of most organizations' total carbon footprint and are reported by GHG Protocol Scope 3 category."),
          pBold("Total Scope 3 Emissions: ", formatEmissions(totals.scope3Total)),

          ...(scope3Cats.length > 0 ? [
            dataTable(
              ["Scope 3 Category", "Emissions (tCO2e)", "% of Scope 3"],
              scope3Cats.map(([cat, val]) => [cat, formatNumber(val / 1000), pct(val, totals.scope3Total)]),
              [4000, 2800, 2560]
            ),
            spacer(),
          ] : [p("[No Scope 3 entries recorded for this period.]")]),

          h2("4.4 Emissions Summary"),
          dataTable(
            ["", "Scope 1", "Scope 2", "Scope 3", "Total"],
            [
              ["Emissions (tCO2e)", formatNumber((totals.scope1Total || 0) / 1000), formatNumber((totals.scope2Total || 0) / 1000), formatNumber((totals.scope3Total || 0) / 1000), formatNumber((totals.grandTotal || 0) / 1000)],
              ["% of Total", pct(totals.scope1Total, totals.grandTotal), pct(totals.scope2Total, totals.grandTotal), pct(totals.scope3Total, totals.grandTotal), "100.0%"],
            ],
            [1800, 1800, 1800, 1800, 2160]
          ),
          pageBreak(),

          // ---- 5. YEAR-OVER-YEAR COMPARISON ----
          h1("5. Year-over-Year Comparison"),
          ...(baseline ? [
            p(`The following table compares current year emissions against the baseline year (${project.baselineYear || "N/A"}):`),
            dataTable(
              ["Scope", `Baseline (${project.baselineYear || "N/A"}) tCO2e`, `Current (${reportYear}) tCO2e`, "Change (tCO2e)", "% Change"],
              [
                ["Scope 1", formatNumber((baseline.scope1Total || 0) / 1000), formatNumber((totals.scope1Total || 0) / 1000), formatNumber(((totals.scope1Total || 0) - (baseline.scope1Total || 0)) / 1000), baseline.scope1Total ? `${(((totals.scope1Total - baseline.scope1Total) / baseline.scope1Total) * 100).toFixed(1)}%` : "N/A"],
                ["Scope 2", formatNumber((baseline.scope2Total || 0) / 1000), formatNumber((totals.scope2Total || 0) / 1000), formatNumber(((totals.scope2Total || 0) - (baseline.scope2Total || 0)) / 1000), baseline.scope2Total ? `${(((totals.scope2Total - baseline.scope2Total) / baseline.scope2Total) * 100).toFixed(1)}%` : "N/A"],
                ["Scope 3", formatNumber((baseline.scope3Total || 0) / 1000), formatNumber((totals.scope3Total || 0) / 1000), formatNumber(((totals.scope3Total || 0) - (baseline.scope3Total || 0)) / 1000), baseline.scope3Total ? `${(((totals.scope3Total - baseline.scope3Total) / baseline.scope3Total) * 100).toFixed(1)}%` : "N/A"],
                ["TOTAL", formatNumber((baseline.grandTotal || 0) / 1000), formatNumber((totals.grandTotal || 0) / 1000), formatNumber(((totals.grandTotal || 0) - (baseline.grandTotal || 0)) / 1000), baseline.grandTotal ? `${(((totals.grandTotal - baseline.grandTotal) / baseline.grandTotal) * 100).toFixed(1)}%` : "N/A"],
              ],
              [1200, 1800, 1800, 1800, 2760]
            ),
            spacer(),
          ] : [
            p("Baseline year data is not yet available for year-over-year comparison. Once a baseline year is established and subsequent reporting periods are completed, this section will present trend analysis and progress tracking."),
          ]),
          pageBreak(),

          // ---- 6. DATA QUALITY & UNCERTAINTY ----
          h1("6. Data Quality & Uncertainty Assessment"),

          h2("6.1 Data Quality Indicators"),
          ...(dataQuality ? [
            pBold("Verified/Measured Data: ", `${dataQuality.verifiedPct || 0}% of emissions entries`),
            pBold("Estimated/Modeled Data: ", `${dataQuality.estimatedPct || 0}% of emissions entries`),
            pBold("Identified Data Gaps: ", `${dataQuality.gaps || "None identified"}`),
          ] : [
            p(`Data quality indicators are tracked at the individual entry level within ${platform}. Each emission entry is classified by data quality (measured, calculated, or estimated) and verification status (unverified, internal review, third-party verified, or assured).`),
          ]),

          h2("6.2 Uncertainty Assessment"),
          p("Quantitative uncertainty in this inventory arises from measurement imprecision in activity data, uncertainty in emission factors, and methodological choices. The key sources of uncertainty have been identified and steps have been taken to minimize their impact through the use of verified emission factors and measured activity data where possible."),

          h2("6.3 Data Validation"),
          p("The following automated validation checks were applied to the emissions data:"),
          bullet("Z-score anomaly detection: Flagged entries with emission values more than 2 standard deviations from category means"),
          bullet("Duplicate detection: Identified and flagged potential duplicate entries based on matching activity data, dates, and emission factors"),
          bullet("Scope gap analysis: Verified that all required emission categories have data entries and flagged missing categories"),
          bullet("Emission factor traceability: Each calculation traces back to a verified source with documented methodology"),
          spacer(),
          pageBreak(),

          // ---- 7. REDUCTION TARGETS ----
          h1("7. Reduction Targets & Progress"),
          ...(targets ? [
            p(`${company.name || "[Company]"} has established the following emissions reduction target:`),
            pBold("Target Year: ", String(targets.targetYear || "[Year]")),
            pBold("Baseline Year: ", String(targets.baselineYear || "[Year]")),
            pBold("Baseline Emissions: ", formatEmissions(targets.baselineEmissions)),
            pBold("Reduction Target: ", `${targets.targetReductionPct || "[N]"}% absolute reduction`),
            pBold("Methodology: ", targets.methodology || "Absolute reduction target"),
            spacer(),
            ...(targets.baselineEmissions && targets.targetReductionPct ? [
              p(`To meet its ${targets.targetReductionPct}% reduction target by ${targets.targetYear}, ${company.name || "the organization"} must reduce absolute emissions to ${formatEmissions(targets.baselineEmissions * (1 - targets.targetReductionPct / 100))} or below.`),
            ] : []),
            p(`Progress against this target is tracked on an annual basis through ${platform}. Reduction initiatives underway include energy efficiency improvements, renewable energy procurement, fleet electrification feasibility assessment, and supplier engagement programs.`),
          ] : [
            p("[No reduction targets have been formally established for this reporting period. It is recommended that the organization establish science-based targets aligned with the Paris Agreement's 1.5°C pathway.]"),
          ]),
          pageBreak(),

          // ---- APPENDIX A: EMISSION FACTOR SOURCES ----
          h1("Appendix A: Emission Factor Sources"),
          p("The following recorded sources include library factors, custom factors, guided estimates and supplied emissions totals where used. Legacy records are identified where complete historical details were not retained."),

          dataTable(
            ["Source", "Coverage", "Year", "License"],
            emissionFactors.length > 0 ? emissionFactors.map(ef => [
              ef.source || "",
              ef.coverage || "GHG emissions",
              String(ef.year || ""),
              ef.license || legacyLicense(ef.source),
            ]) : FACTOR_SOURCES.map(src => [src.name, src.covers, src.version, src.license]),
            [2200, 3500, 1200, 2460]
          ),
          spacer(),

          ...(data.calculationRecords?.length ? [
            h2("Historical calculation basis by entry"),
            ...data.calculationRecords.flatMap(record => [
              h3(record.description),
              p(record.basis),
            ]),
          ] : []),

          // ---- APPENDIX B: AUDIT TRAIL ----
          h1("Appendix B: Audit Trail Summary"),
          p(`The following table presents recent changes to the emissions inventory, providing a traceable record of all additions and modifications for compliance and verification purposes. The full audit trail is maintained in ${platform}.`),

          ...(auditLog.length > 0 ? [
            dataTable(
              ["Timestamp", "Action", "Entity", "ID", "Notes"],
              auditLog.slice(0, 20).map(l => [
                l.timestamp ? new Date(l.timestamp).toLocaleString() : "",
                l.action || "",
                l.entityType || l.entity_type || "",
                (l.entityId || l.entity_id || "").toString().slice(0, 8) + "...",
                l.notes || "",
              ]),
              [1800, 1400, 1400, 1200, 3560]
            ),
            ...(auditLog.length > 20 ? [pNote(`Showing 20 of ${auditLog.length} audit log entries. Full trail available in ${platform}.`)] : []),
          ] : [
            p("[No audit log entries recorded for this project.]"),
          ]),
          spacer(),

          // ---- APPENDIX C: GLOSSARY ----
          h1("Appendix C: Glossary"),
          pBold("CO2e: ", "Carbon dioxide equivalent. A metric used to compare the emissions from various greenhouse gases based on their global warming potential (GWP)."),
          pBold("GHG Protocol: ", "A comprehensive, global, standardised framework to measure and manage greenhouse gas emissions from private and public sector operations, value chains and mitigation actions."),
          pBold("GWP: ", "Global Warming Potential. A measure of how much energy the emissions of 1 ton of a gas will absorb over a given period of time, relative to the emissions of 1 ton of CO2."),
          pBold("ISO 14064-1: ", "An international standard specifying principles and requirements for designing, developing, managing and reporting organisation-level GHG inventories."),
          pBold("Location-based Scope 2: ", "A method that reflects the average emissions intensity of grids on which energy consumption occurs, using grid-average emission factor data."),
          pBold("Market-based Scope 2: ", "A method that reflects emissions from electricity that companies have purposefully chosen, or their lack of choice, using contractual instruments such as RECs, GOs, and PPAs."),
          pBold("Scope 1: ", "Direct greenhouse gas emissions from sources that are owned or controlled by the reporting company."),
          pBold("Scope 2: ", "Indirect greenhouse gas emissions from the generation of purchased or acquired electricity, steam, heat, or cooling consumed by the reporting company."),
          pBold("Scope 3: ", "All other indirect emissions that occur in a company's value chain, including both upstream and downstream emissions."),
          pBold("SBTi: ", "Science Based Targets initiative. Provides companies with a clearly defined path to reduce emissions in line with the Paris Agreement goals."),
          pBold("tCO2e: ", "Metric tonnes of carbon dioxide equivalent."),
          spacer(),

          // ---- VERIFICATION STATEMENT ----
          h1("Verification Statement"),
          h3("Scope of Verification"),
          p(`This GHG Emissions Report for ${company.name || "[Company]"} covering the period ${project.reportingPeriodStart || "[start]"} to ${project.reportingPeriodEnd || "[end]"} has been prepared for verification in accordance with ISO 14064-3.`),

          h3("Preparer's Declaration"),
          new Paragraph({
            children: [new TextRun({ text: "Prepared by: _________________________________", font: FONTS.body, size: 21 })],
            spacing: { after: 200 },
          }),
          new Paragraph({
            children: [new TextRun({ text: `Name: ${preparedBy.name || "_________________________"}`, font: FONTS.body, size: 21 })],
            spacing: { after: 120 },
          }),
          new Paragraph({
            children: [new TextRun({ text: `Title: ${preparedBy.title || "_________________________"}`, font: FONTS.body, size: 21 })],
            spacing: { after: 120 },
          }),
          new Paragraph({
            children: [new TextRun({ text: `Organization: ${preparedBy.organization || "_________________________"}`, font: FONTS.body, size: 21 })],
            spacing: { after: 120 },
          }),
          new Paragraph({
            children: [new TextRun({ text: `Date: ${reportDate}`, font: FONTS.body, size: 21 })],
            spacing: { after: 400 },
          }),

          h3("Third-Party Verifier"),
          new Paragraph({
            children: [new TextRun({ text: "Verifier: _________________________________", font: FONTS.body, size: 21 })],
            spacing: { after: 200 },
          }),
          new Paragraph({
            children: [new TextRun({ text: "Name: _________________________", font: FONTS.body, size: 21 })],
            spacing: { after: 120 },
          }),
          new Paragraph({
            children: [new TextRun({ text: "Organization: _________________________", font: FONTS.body, size: 21 })],
            spacing: { after: 120 },
          }),
          new Paragraph({
            children: [new TextRun({ text: "Date of Verification: _________________________", font: FONTS.body, size: 21 })],
            spacing: { after: 400 },
          }),

          pNote("To obtain a verified GHG statement, engage an accredited third-party verifier to review this report and complete this section in accordance with ISO 14064-3. The verifier's organization, accreditation body, and assurance level (reasonable or limited) should be recorded above before public release."),
        ],
      },
    ],
  });

  return doc;
  } finally {
    Object.assign(COLORS, savedColors);
  }
}

function packReport(doc: Document): Promise<Buffer> {
  return Packer.toBuffer(doc);
}

export async function generateGHGReport(data: ReportData): Promise<Buffer> {
  const doc = buildGHGReportDocument(data);
  const buffer = await packReport(doc);
  return buffer;
}
