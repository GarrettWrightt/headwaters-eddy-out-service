import { describe, it, expect, vi, afterEach } from "vitest";
import { downloadFile } from "../../client/src/lib/download";

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

describe("downloadFile", () => {
  it("throws the server's message instead of saving an error body as a file", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      clone: () => ({ json: async () => ({ message: "Could not generate the disclosure PDF. Please try again." }) }),
    }) as any;
    await expect(downloadFile("/api/projects/x/disclosures.pdf", "x.pdf")).rejects.toThrow(/Could not generate the disclosure PDF/);
  });

  it("gives a session hint when a 401 has no JSON body", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      clone: () => ({ json: async () => { throw new Error("not json"); } }),
    }) as any;
    await expect(downloadFile("/api/projects/x/disclosures.pdf", "x.pdf")).rejects.toThrow(/session may have expired/i);
  });

  it("saves the file via an anchor when the response is ok", async () => {
    const blob = { type: "application/pdf" };
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => blob }) as any;
    const click = vi.fn();
    const anchor: any = { click, remove: vi.fn(), href: "", download: "" };
    const createObjectURL = vi.fn(() => "blob:fake");
    const revokeObjectURL = vi.fn();
    (globalThis as any).URL.createObjectURL = createObjectURL;
    (globalThis as any).URL.revokeObjectURL = revokeObjectURL;
    (globalThis as any).document = { createElement: vi.fn(() => anchor), body: { appendChild: vi.fn() } };

    await downloadFile("/api/projects/x/disclosures.pdf", "report.pdf");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchor.download).toBe("report.pdf");
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake");

    delete (globalThis as any).document;
  });
});
