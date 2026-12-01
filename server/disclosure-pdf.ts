import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB, type PDFImage } from "pdf-lib";
import type { FrameworkDisclosure, InventorySummary } from "@shared/disclosure";

/**
 * Disclosure PDF: one framework (or all) for one inventory, laid out for
 * submission or a board pack. Pure JS with built-in fonts, so it runs in
 * serverless bundles without font files.
 */
export interface DisclosurePdfInput {
  summary: InventorySummary;
  frameworks: FrameworkDisclosure[];
  inventoryName: string;
  clientName: string | null;
  quality: { score: number; grade: string } | null;
  boundaryLines: string[];
  uncertainty?: { pct: number; rating: string; lowT: number; highT: number } | null;
  signedOffAt: Date | null;
  brand: { name: string; color?: string | null; whiteLabel?: boolean; logo?: { data: Buffer | Uint8Array; type: string } };
  generatedAt?: Date;
}

export const PAGE = { w: 612, h: 792, margin: 54 }; // US Letter, 0.75in margins
const STATUS_LABEL: Record<string, string> = { ready: "Ready", missing: "Missing", optional: "Optional", review: "Review" };

// Built-in fonts cover WinAnsi only; map common symbols and drop the rest.
const REPLACE: Record<string, string> = { "₂": "2", "₄": "4", "≈": "~", "→": "->", "≥": ">=", "≤": "<=", "−": "-", " ": " ", " ": " ", "✓": "Yes", "·": "-" };
export function pdfSafe(text: unknown): string {
  return String(text ?? "")
    .replace(/[₂₄≈→≥≤−  ✓·]/g, (c) => REPLACE[c] ?? "")
    .replace(/[^\x09\x0a\x0d\x20-\x7e -ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, "");
}

export function hexToRgb(hex?: string | null): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  const v = m ? m[1] : "0D9488";
  return rgb(parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255);
}

const fmtT = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 3 : 1 });

export class Layout {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];
  constructor(public doc: PDFDocument, public font: PDFFont, public bold: PDFFont, public accent: RGB, private header: string) { this.newPage(); }

  newPage() {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.pages.push(this.page);
    this.page.drawRectangle({ x: 0, y: PAGE.h - 6, width: PAGE.w, height: 6, color: this.accent });
    if (this.pages.length > 1) {
      this.page.drawText(pdfSafe(this.header), { x: PAGE.margin, y: PAGE.h - 30, size: 8, font: this.font, color: rgb(0.45, 0.45, 0.45) });
      this.y = PAGE.h - 52;
    } else {
      this.y = PAGE.h - PAGE.margin;
    }
  }
  ensure(height: number) { if (this.y - height < PAGE.margin + 20) this.newPage(); }

  wrap(text: string, size: number, width: number, font = this.font): string[] {
    const lines: string[] = [];
    for (const para of pdfSafe(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
        if (line) lines.push(line);
        // Hard-break words longer than the column.
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
          let cut = w.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
          lines.push(w.slice(0, cut));
          w = w.slice(cut);
        }
        line = w;
      }
      lines.push(line);
    }
    return lines;
  }

  text(text: string, opts: { size?: number; bold?: boolean; color?: RGB; gap?: number; indent?: number } = {}) {
    const size = opts.size ?? 10, font = opts.bold ? this.bold : this.font, lh = size * 1.35;
    for (const line of this.wrap(text, size, PAGE.w - 2 * PAGE.margin - (opts.indent ?? 0), font)) {
      this.ensure(lh);
      this.page.drawText(line, { x: PAGE.margin + (opts.indent ?? 0), y: this.y - size, size, font, color: opts.color ?? rgb(0.1, 0.1, 0.12) });
      this.y -= lh;
    }
    this.y -= opts.gap ?? 4;
  }

  heading(text: string) {
    this.ensure(40);
    this.y -= 10;
    this.text(text, { size: 13, bold: true, color: this.accent, gap: 2 });
    this.page.drawLine({ start: { x: PAGE.margin, y: this.y + 2 }, end: { x: PAGE.w - PAGE.margin, y: this.y + 2 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
    this.y -= 8;
  }

  /** Table with wrapped cells; repeats the header row on new pages. */
  table(headers: string[], rows: string[][], widths: number[], opts: { align?: Array<"left" | "right">; size?: number } = {}) {
    const size = opts.size ?? 8.5, lh = size * 1.3, pad = 4;
    const total = PAGE.w - 2 * PAGE.margin;
    const cols = widths.map((w) => (w / widths.reduce((a, b) => a + b, 0)) * total);
    const drawRow = (cells: string[], header: boolean) => {
      const font = header ? this.bold : this.font;
      const wrapped = cells.map((c, i) => this.wrap(c, size, cols[i] - 2 * pad, font));
      const h = Math.max(...wrapped.map((l) => l.length)) * lh + 2 * pad;
      if (this.y - h < PAGE.margin + 20) { this.newPage(); if (!header) drawRow(headers, true); }
      if (header) this.page.drawRectangle({ x: PAGE.margin, y: this.y - h, width: total, height: h, color: rgb(0.94, 0.95, 0.95) });
      let x = PAGE.margin;
      wrapped.forEach((lines, i) => {
        lines.forEach((line, j) => {
          const right = opts.align?.[i] === "right";
          const w = font.widthOfTextAtSize(line, size);
          this.page.drawText(line, { x: right ? x + cols[i] - pad - w : x + pad, y: this.y - pad - size - j * lh + 1, size, font, color: rgb(0.1, 0.1, 0.12) });
        });
        x += cols[i];
      });
      this.y -= h;
      this.page.drawLine({ start: { x: PAGE.margin, y: this.y }, end: { x: PAGE.margin + total, y: this.y }, thickness: 0.4, color: rgb(0.85, 0.85, 0.85) });
    };
    drawRow(headers, true);
    rows.forEach((r) => drawRow(r, false));
    this.y -= 8;
  }
}

export async function generateDisclosurePdf(input: DisclosurePdfInput): Promise<Uint8Array> {
  const { summary: s, frameworks, brand } = input;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(brand.color);
  const title = frameworks.length === 1 ? frameworks[0].name : "Climate disclosures";
  const subject = [input.clientName, input.inventoryName].filter(Boolean).join(" - ");
  doc.setTitle(pdfSafe(`${title}: ${subject}`));
  doc.setAuthor(pdfSafe(brand.name));
  doc.setCreator(brand.whiteLabel ? pdfSafe(brand.name) : "Headwaters Carbon Accounting");
  const L = new Layout(doc, font, bold, accent, `${title} | ${subject} | ${s.period.start} to ${s.period.end}`);

  // Cover block
  let logo: PDFImage | null = null;
  if (brand.logo) {
    try { logo = brand.logo.type === "png" ? await doc.embedPng(brand.logo.data) : await doc.embedJpg(brand.logo.data); } catch { logo = null; }
  }
  if (logo) {
    const scale = Math.min(140 / logo.width, 48 / logo.height);
    L.page.drawImage(logo, { x: PAGE.margin, y: L.y - logo.height * scale, width: logo.width * scale, height: logo.height * scale });
    L.y -= logo.height * scale + 14;
  }
  L.text(brand.name, { size: 10, color: rgb(0.4, 0.4, 0.4), gap: 6 });
  L.text(title, { size: 22, bold: true, gap: 4 });
  L.text(subject, { size: 13, gap: 2 });
  L.text(`Reporting period ${s.period.start} to ${s.period.end}${s.location ? ` | ${s.location}` : ""}`, { size: 10, color: rgb(0.35, 0.35, 0.35), gap: 2 });
  const generated = (input.generatedAt ?? new Date()).toISOString().slice(0, 10);
  L.text(`Prepared ${generated}${input.signedOffAt ? ` | Inventory signed off ${input.signedOffAt.toISOString().slice(0, 10)}` : " | Inventory not yet signed off"}`, { size: 10, color: rgb(0.35, 0.35, 0.35), gap: 10 });

  // Emissions summary
  L.heading("Greenhouse gas emissions");
  L.table(
    ["", "tCO2e"],
    [
      ["Scope 1 (direct)", fmtT(s.scope1T)],
      ["Scope 2, location-based", fmtT(s.scope2.locationT)],
      ["Scope 2, market-based", fmtT(s.scope2.marketT)],
      ["Scope 3 (value chain)", fmtT(s.scope3T)],
      ["Total, location-based", fmtT(s.totalLocationT)],
      ["Total, market-based", fmtT(s.totalMarketT)],
    ],
    [3, 1], { align: ["left", "right"], size: 9.5 },
  );
  L.text(`By gas: CO2 ${fmtT(s.gasesT.co2)} t, CH4 ${fmtT(s.gasesT.ch4)} t, N2O ${fmtT(s.gasesT.n2o)} t. Global warming potentials from IPCC AR6 unless an entry records otherwise.`, { size: 8.5, color: rgb(0.35, 0.35, 0.35) });
  const intensity = [
    s.intensity.perRevenue && `${fmtT(s.intensity.perRevenue.market)} ${s.intensity.perRevenue.unit} (market-based)`,
    s.intensity.perEmployee && `${fmtT(s.intensity.perEmployee.market)} tCO2e per employee`,
    s.intensity.perFloorArea && `${fmtT(s.intensity.perFloorArea.market)} ${s.intensity.perFloorArea.unit}`,
  ].filter(Boolean);
  if (intensity.length) L.text(`Intensity: ${intensity.join("; ")}.`, { size: 9 });
  if (s.scope2.notes?.length) L.text(`Scope 2 notes: ${s.scope2.notes.join(" ")}`, { size: 8.5, color: rgb(0.35, 0.35, 0.35) });

  const cats = s.scope3ByCategory.filter((c) => c.tco2e > 0);
  if (cats.length) {
    L.heading("Scope 3 by category");
    L.table(["Category", "tCO2e", "Entries"], cats.map((c) => [c.label, fmtT(c.tco2e), String(c.entries)]), [5, 1.2, 0.8], { align: ["left", "right", "right"] });
  }

  // Framework datapoints
  for (const f of frameworks) {
    L.heading(`${f.name}: ${Math.round(f.readiness * 100)}% of required datapoints ready`);
    if (f.scopeNote) L.text(f.scopeNote, { size: 8.5, color: rgb(0.35, 0.35, 0.35), gap: 6 });
    L.table(
      ["Datapoint", "Value", "Status", "Note"],
      f.datapoints.map((d) => [
        `${d.label}${d.required ? "" : " (optional)"}`,
        d.value == null || d.value === "" ? "-" : `${typeof d.value === "number" ? fmtT(d.value) : d.value}${d.unit ? ` ${d.unit}` : ""}`,
        STATUS_LABEL[d.status] ?? d.status,
        d.status === "ready" ? (d.note && /disclose|residual|proxy/i.test(d.note) ? d.note : "") : d.note ?? "",
      ]),
      [3, 2.6, 0.9, 2.5],
    );
  }

  // Methodology and quality
  L.heading("Boundary, method and data quality");
  L.text(`Organisational boundary: ${s.consolidationApproach ? s.consolidationApproach.replace(/_/g, " ") : "not stated"}. Base year: ${s.baseYear ?? "not set"}.`, { size: 9 });
  if (input.uncertainty) L.text(`Uncertainty: +/-${input.uncertainty.pct.toFixed(1)}% at 95% confidence (${input.uncertainty.rating} on the GHG Protocol scale), so location-based emissions lie between ${fmtT(input.uncertainty.lowT)} and ${fmtT(input.uncertainty.highT)} tCO2e. Combined by error propagation (IPCC Approach 1) from per-entry uncertainty, using recorded values or defaults from data quality.`, { size: 9 });
  L.text(`Data quality: ${input.quality ? `${input.quality.grade} (${input.quality.score.toFixed(1)} on a 1 to 5 scale, 1 best, emissions-weighted)` : "not scored"}. Share of emissions verified: ${Math.round(s.verifiedShare * 100)}%. Entries: ${s.entryCount}.`, { size: 9 });
  if (s.factorSources.length) L.text(`Emission factor sources: ${s.factorSources.join("; ")}.`, { size: 9 });
  for (const line of input.boundaryLines) L.text(line, { size: 8.5, color: rgb(0.25, 0.25, 0.25), gap: 2 });

  L.y -= 6;
  L.text(`Prepared by ${brand.name} under the GHG Protocol Corporate Standard${brand.whiteLabel ? "" : " using Headwaters Carbon Accounting"}. This document summarises the inventory records; it is not an assurance or verification statement.`, { size: 8, color: rgb(0.4, 0.4, 0.4) });

  // Page numbers last, once the page count is known.
  L.pages.forEach((pg, i) => {
    const label = `Page ${i + 1} of ${L.pages.length}`;
    pg.drawText(label, { x: PAGE.w - PAGE.margin - font.widthOfTextAtSize(label, 8), y: 30, size: 8, font, color: rgb(0.5, 0.5, 0.5) });
    pg.drawText(pdfSafe(brand.name), { x: PAGE.margin, y: 30, size: 8, font, color: rgb(0.5, 0.5, 0.5) });
  });
  return doc.save();
}
