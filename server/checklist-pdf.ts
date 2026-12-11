import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Layout, PAGE, pdfSafe, hexToRgb } from "./disclosure-pdf";

/**
 * Data-collection checklist PDF: a real, one-click download that works the
 * same from every page that produces a checklist (the public checklist, the
 * Data Collection Planner, a shared client checklist, and a project's data
 * requests). Pure pdf-lib with built-in fonts, so it runs in serverless
 * bundles with no popup window and no browser print dialog.
 */
export interface ChecklistItem {
  title: string;
  badges?: string[];
  why?: string;
  what?: string[];
  where?: string[];
}
export interface ChecklistSection {
  heading: string;
  items: ChecklistItem[];
}
export interface ChecklistPdfInput {
  title: string;
  subtitle?: string;
  intro?: string;
  sections: ChecklistSection[];
  brand?: { name?: string | null; color?: string | null };
  generatedAt?: Date;
}

export async function generateChecklistPdf(input: ChecklistPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(input.brand?.color);
  const brandName = input.brand?.name || "Headwaters";
  doc.setTitle(pdfSafe(input.title));
  doc.setAuthor(pdfSafe(brandName));
  doc.setCreator("Headwaters Carbon Accounting");

  const L = new Layout(doc, font, bold, accent, pdfSafe([input.title, input.subtitle].filter(Boolean).join(" | ")));

  // Cover block
  L.text(brandName, { size: 10, color: rgb(0.4, 0.4, 0.4), gap: 6 });
  L.text(input.title, { size: 22, bold: true, gap: 4 });
  if (input.subtitle) L.text(input.subtitle, { size: 12, color: rgb(0.35, 0.35, 0.35), gap: 2 });
  const generated = (input.generatedAt ?? new Date()).toISOString().slice(0, 10);
  L.text(`Prepared ${generated}`, { size: 10, color: rgb(0.35, 0.35, 0.35), gap: input.intro ? 8 : 12 });
  if (input.intro) L.text(input.intro, { size: 10, color: rgb(0.2, 0.2, 0.22), gap: 12 });

  const BOX = 9;
  for (const section of input.sections) {
    if (!section.items.length) continue;
    L.heading(section.heading);
    for (const item of section.items) {
      // Checkbox aligned with the first line of the item title.
      L.ensure(BOX + 6);
      L.page.drawRectangle({ x: PAGE.margin, y: L.y - BOX, width: BOX, height: BOX, borderColor: rgb(0.45, 0.45, 0.45), borderWidth: 1 });
      L.text(item.title, { size: 11, bold: true, indent: BOX + 8, gap: item.badges?.length ? 1 : 3 });
      if (item.badges?.length) L.text(item.badges.join("  ·  "), { size: 8.5, color: rgb(0.4, 0.4, 0.42), indent: BOX + 8, gap: 3 });
      if (item.why) L.text(item.why, { size: 9.5, color: rgb(0.3, 0.3, 0.32), indent: BOX + 8, gap: 4 });
      if (item.what?.length) {
        L.text("What to collect", { size: 8.5, bold: true, color: rgb(0.3, 0.3, 0.32), indent: BOX + 8, gap: 1 });
        for (const w of item.what) L.text(`- ${w}`, { size: 9.5, indent: BOX + 18, gap: 1 });
        L.y -= 3;
      }
      if (item.where?.length) {
        L.text("Where to find it", { size: 8.5, bold: true, color: rgb(0.3, 0.3, 0.32), indent: BOX + 8, gap: 1 });
        for (const s of item.where) L.text(`- ${s}`, { size: 9.5, indent: BOX + 18, gap: 1 });
        L.y -= 3;
      }
      L.y -= 6;
    }
  }

  return doc.save();
}
