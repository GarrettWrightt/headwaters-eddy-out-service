import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Layout, PAGE, hexToRgb, pdfSafe } from "./disclosure-pdf";
import type { AssuranceReadiness } from "@shared/assurance";

export interface EvidenceRow {
  scope: number;
  category: string;
  description: string;
  activity: string;
  factor: string;
  factorValue: string;
  source: string;
  sourceLocation: string;
  checksum: string;
  evidence: string;
  dataQuality: string;
  verification: string;
  uncertaintyPct: string;
  tco2e: number;
}

export interface AssurancePackInput {
  readiness: AssuranceReadiness;
  evidence: EvidenceRow[];
  inventoryName: string;
  clientName: string | null;
  period: { start: string; end: string };
  location: string | null;
  baseYear: string | null;
  consolidationApproach: string | null;
  signoff: { submittedBy: string | null; submittedAt: Date | null; approvedBy: string | null; approvedAt: Date | null } | null;
  boundaryLines: string[];
  factorLibraryVersion: string | null;
  brand: { name: string; color?: string | null; whiteLabel?: boolean };
  generatedAt?: Date;
}

const fmtT = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 3 : 1 });
const date = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "not recorded");
const SEV: Record<string, string> = { blocker: "Must fix", important: "Important", advisory: "Advisory" };

export async function generateAssurancePack(input: AssurancePackInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(input.brand.color);
  doc.setTitle(pdfSafe(`Assurance pack: ${input.clientName ?? ""} ${input.inventoryName}`));
  doc.setAuthor(pdfSafe(input.brand.name));
  const L = new Layout(doc, font, bold, accent, `Assurance pack | ${[input.clientName, input.inventoryName].filter(Boolean).join(" - ")} | ${input.period.start} to ${input.period.end}`);

  L.text(input.brand.name, { size: 10, color: rgb(0.4, 0.4, 0.4), gap: 6 });
  L.text("Assurance pack", { size: 22, bold: true, gap: 4 });
  L.text([input.clientName, input.inventoryName].filter(Boolean).join(" - "), { size: 13, gap: 2 });
  L.text(`Reporting period ${input.period.start} to ${input.period.end}${input.location ? ` | ${input.location}` : ""}`, { size: 10, color: rgb(0.35, 0.35, 0.35), gap: 2 });
  L.text(`Prepared ${(input.generatedAt ?? new Date()).toISOString().slice(0, 10)} for limited assurance. Every line below traces to a record.`, { size: 10, color: rgb(0.35, 0.35, 0.35), gap: 10 });

  L.heading(`Assurance readiness: ${input.readiness.score} of 100 (${input.readiness.grade})`);
  L.table(
    ["Check", "Priority", "Result", "Detail"],
    input.readiness.checks.map((c) => [c.label, SEV[c.severity] ?? c.severity, c.passed ? "Pass" : "Gap", c.detail]),
    [2.4, 1, 0.8, 4],
  );

  L.heading("Boundary, base year and method");
  L.text(`Organisational boundary: ${input.consolidationApproach ? input.consolidationApproach.replace(/_/g, " ") : "not stated"}. Base year: ${input.baseYear ?? "not set"}. Factor library version: ${input.factorLibraryVersion ?? "n/a"}.`, { size: 9 });
  for (const line of input.boundaryLines) L.text(line, { size: 8.5, color: rgb(0.25, 0.25, 0.25), gap: 2 });

  L.heading("Sign-off");
  if (input.signoff && (input.signoff.approvedAt || input.signoff.submittedAt)) {
    L.text(`Submitted by ${input.signoff.submittedBy ?? "unknown"} on ${date(input.signoff.submittedAt)}. Approved by ${input.signoff.approvedBy ?? "pending"} on ${date(input.signoff.approvedAt)}.`, { size: 9 });
  } else {
    L.text("This inventory is not yet signed off. An auditor will expect a documented approval by a second person.", { size: 9, color: rgb(0.5, 0.3, 0.1) });
  }

  L.heading(`Evidence index (${input.evidence.length} entries, ${fmtT(input.readiness.totalTco2e)} tCO2e)`);
  L.text("Each entry with the factor used, where it was published, and the evidence on file. The full data is also in the CSV export.", { size: 8.5, color: rgb(0.35, 0.35, 0.35), gap: 4 });
  L.table(
    ["Entry", "tCO2e", "Factor and source", "Evidence", "Review"],
    input.evidence.map((e) => [
      `S${e.scope} ${e.description}`,
      fmtT(e.tco2e),
      `${e.factor} (${e.factorValue}). ${e.source}${e.sourceLocation ? `, ${e.sourceLocation}` : ""}`,
      e.evidence || "none",
      e.verification,
    ]),
    [2.6, 0.7, 3.2, 1.6, 1.1],
    { size: 7.5 },
  );

  L.y -= 6;
  L.text(`Prepared by ${input.brand.name}${input.brand.whiteLabel ? "" : " using Headwaters Carbon Accounting"}. This pack summarises the inventory records to support assurance; it is not itself an assurance opinion.`, { size: 8, color: rgb(0.4, 0.4, 0.4) });

  L.pages.forEach((pg, i) => {
    const label = `Page ${i + 1} of ${L.pages.length}`;
    pg.drawText(label, { x: PAGE.w - PAGE.margin - font.widthOfTextAtSize(label, 8), y: 30, size: 8, font, color: rgb(0.5, 0.5, 0.5) });
    pg.drawText(pdfSafe(input.brand.name), { x: PAGE.margin, y: 30, size: 8, font, color: rgb(0.5, 0.5, 0.5) });
  });
  return doc.save();
}

export function evidenceCsv(rows: EvidenceRow[]): string {
  const cols = ["Scope", "Category", "Description", "Activity", "Factor", "Factor value", "Source file", "Source location", "Checksum", "Evidence reference", "Data quality", "Verification", "Uncertainty %", "tCO2e"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = rows.map((r) => [r.scope, r.category, r.description, r.activity, r.factor, r.factorValue, r.source, r.sourceLocation, r.checksum, r.evidence, r.dataQuality, r.verification, r.uncertaintyPct, r.tco2e].map(esc).join(","));
  return [cols.map(esc).join(","), ...lines].join("\n");
}
