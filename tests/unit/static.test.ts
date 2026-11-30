import { describe, it, expect, vi, afterEach } from "vitest";
import path from "path";

const existsSyncMock = vi.fn();
const sendFileMock = vi.fn();
const staticMiddlewareMarker = (_req: unknown, _res: unknown, next: () => void) => next();
const expressStaticMock = vi.fn(() => staticMiddlewareMarker);

vi.mock("fs", () => ({
  default: { existsSync: (p: string) => existsSyncMock(p) },
}));

vi.mock("express", () => {
  const fn: any = vi.fn(() => ({}));
  fn.static = (...args: unknown[]) => expressStaticMock(...args);
  return { default: fn };
});

afterEach(() => {
  existsSyncMock.mockReset();
  sendFileMock.mockReset();
  expressStaticMock.mockClear();
  vi.resetModules();
});

function fakeApp() {
  const handlers: Array<{ path?: string; handler: (req: any, res: any) => void }> = [];
  return {
    handlers,
    use: vi.fn((arg1: unknown, arg2?: unknown) => {
      if (typeof arg1 === "string" && typeof arg2 === "function") {
        handlers.push({ path: arg1, handler: arg2 as (req: any, res: any) => void });
      } else if (typeof arg1 === "function") {
        handlers.push({ handler: arg1 as (req: any, res: any) => void });
      }
    }),
  };
}

describe("server/static.ts serveStatic", () => {
  it("throws when build directory is missing", async () => {
    existsSyncMock.mockReturnValue(false);
    const mod = await import("../../server/static");
    const app = fakeApp();
    expect(() => mod.serveStatic(app as any)).toThrowError(
      /Could not find the build directory/
    );
  });

  it("registers static middleware and SPA fallback when build exists", async () => {
    existsSyncMock.mockReturnValue(true);
    const mod = await import("../../server/static");
    const app = fakeApp();
    mod.serveStatic(app as any);

    expect(expressStaticMock).toHaveBeenCalledTimes(1);
    expect(app.use).toHaveBeenCalledTimes(2);

    const fallback = app.handlers.find((h) => h.path === "/{*path}");
    expect(fallback).toBeDefined();

    const setHeader = vi.fn();
    fallback?.handler({}, { sendFile: sendFileMock, setHeader });
    expect(setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(sendFileMock).toHaveBeenCalledTimes(1);
    const calledWith = sendFileMock.mock.calls[0]?.[0] as string;
    expect(calledWith).toMatch(/index\.html$/);
    // The path used should be deterministic
    expect(path.basename(calledWith)).toBe("index.html");
  });

  it("serves an explicit bundled directory for development previews", async () => {
    existsSyncMock.mockReturnValue(true);
    const { serveStatic } = await import("../../server/static");
    const app = fakeApp();
    const directory = path.resolve("dist/public");
    serveStatic(app as any, directory);
    expect(expressStaticMock).toHaveBeenCalledWith(directory, expect.objectContaining({ index: false }));
    const setHeader = vi.fn();
    const options = expressStaticMock.mock.calls[0][1] as any;
    options.setHeaders({ setHeader }, path.join(directory, "index.html"));
    expect(setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});
