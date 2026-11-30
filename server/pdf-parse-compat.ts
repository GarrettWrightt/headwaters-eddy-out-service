import { PDFParse } from "pdf-parse";

export async function parsePDF(buffer: Buffer): Promise<{ text: string; numpages: number }> {
  // pdf-parse v2 exposes a class, not the v1 callable CommonJS export.
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return { text: result.text ?? "", numpages: result.total ?? 1 };
  } finally {
    await parser.destroy();
  }
}
