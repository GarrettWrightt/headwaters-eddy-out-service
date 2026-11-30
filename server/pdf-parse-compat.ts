export async function parsePDF(buffer: Buffer): Promise<{ text: string; numpages: number }> {
  // Loaded on first use: pdf-parse pulls in pdf.js and a native canvas package at import time,
  // and a failure there must only affect PDF import, never the whole API (e.g. on serverless hosts).
  // Load the native canvas package explicitly first: pdf-parse requires it in a way serverless
  // file tracing cannot follow, and pdf.js fails at import without it (DOMMatrix polyfill).
  await import("@napi-rs/canvas").catch(() => null);
  const { PDFParse } = await import("pdf-parse");
  // Use the worker code embedded in pdf-parse/worker instead of a pdf.worker.mjs file on disk,
  // which serverless bundles do not include.
  const { getData } = await import("pdf-parse/worker");
  PDFParse.setWorker(getData());
  // pdf-parse v2 exposes a class, not the v1 callable CommonJS export.
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return { text: result.text ?? "", numpages: result.total ?? 1 };
  } finally {
    await parser.destroy();
  }
}
