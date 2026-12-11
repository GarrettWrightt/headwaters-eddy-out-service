import { describe, it, expect } from "vitest";
import { generateChecklistPdf } from "../../server/checklist-pdf";

const headerBytes = (buf: Uint8Array) => String.fromCharCode(...buf.slice(0, 5));

describe("generateChecklistPdf", () => {
  it("produces a valid PDF for a full checklist", async () => {
    const pdf = await generateChecklistPdf({
      title: "Data Collection Checklist",
      subtitle: "Acme Co · US · 2026",
      intro: "Tick each item once collected.",
      sections: [
        {
          heading: "Scope 1 — Direct emissions",
          items: [
            { title: "Natural gas bills", badges: ["easy to collect", "kWh"], why: "Shows how much gas you burned.", what: ["Total kWh", "Months covered"], where: ["Supplier portal", "Facilities team"] },
          ],
        },
        { heading: "Scope 2 — Purchased energy", items: [{ title: "Electricity bills" }] },
      ],
    });
    expect(headerBytes(pdf)).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it("handles items with no optional fields and long wrapping text", async () => {
    const long = "This is a deliberately long line of text ".repeat(20);
    const pdf = await generateChecklistPdf({
      title: "Checklist",
      sections: [{ heading: "Only section", items: [{ title: long, why: long, what: [long], where: [long] }] }],
    });
    expect(headerBytes(pdf)).toBe("%PDF-");
  });

  it("paginates a large checklist across multiple pages without throwing", async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ title: `Item ${i + 1}`, why: "Reason", what: ["a", "b"], where: ["c"] }));
    const pdf = await generateChecklistPdf({ title: "Big", sections: [{ heading: "Many", items }] });
    expect(headerBytes(pdf)).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(3000);
  });
});
