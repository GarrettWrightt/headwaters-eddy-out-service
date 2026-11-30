import { describe, it, expect, vi, afterEach } from "vitest";

const pdfParseMock = vi.fn();
const destroyMock = vi.fn();

vi.mock("pdf-parse", () => ({
  PDFParse: class {
    getText() { return pdfParseMock(); }
    destroy() { return destroyMock(); }
  },
}));

afterEach(() => {
  pdfParseMock.mockReset();
  destroyMock.mockReset();
  vi.resetModules();
});

describe("pdf-parse-compat parsePDF", () => {
  it("returns text and numpages from the underlying parser", async () => {
    pdfParseMock.mockResolvedValue({ text: "hello world", total: 3 });
    const { parsePDF } = await import("../../server/pdf-parse-compat");
    const result = await parsePDF(Buffer.from("ignored"));
    expect(result).toEqual({ text: "hello world", numpages: 3 });
    expect(pdfParseMock).toHaveBeenCalledTimes(1);
    expect(destroyMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to defaults when parser returns missing fields", async () => {
    pdfParseMock.mockResolvedValue({});
    const { parsePDF } = await import("../../server/pdf-parse-compat");
    const result = await parsePDF(Buffer.from("ignored"));
    expect(result).toEqual({ text: "", numpages: 1 });
  });
  it("cleans up the parser when parsing fails", async () => {
    pdfParseMock.mockRejectedValue(new Error("invalid PDF"));
    const { parsePDF } = await import("../../server/pdf-parse-compat");
    await expect(parsePDF(Buffer.from("invalid"))).rejects.toThrow("invalid PDF");
    expect(destroyMock).toHaveBeenCalledTimes(1);
  });
});
