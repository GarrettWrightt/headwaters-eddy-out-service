import { describe, it, expect, vi, afterEach } from "vitest";

const pdfParseMock = vi.fn();
const destroyMock = vi.fn();
const setWorkerMock = vi.fn();

vi.mock("pdf-parse", () => ({
  PDFParse: class {
    static setWorker(src: string) { return setWorkerMock(src); }
    getText() { return pdfParseMock(); }
    destroy() { return destroyMock(); }
  },
}));
// The embedded worker keeps PDF parsing working where pdf.worker.mjs is not on disk (serverless).
vi.mock("pdf-parse/worker", () => ({ getData: () => "data:embedded-worker" }));
vi.mock("@napi-rs/canvas", () => ({}));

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
    expect(setWorkerMock).toHaveBeenCalledWith("data:embedded-worker");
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
