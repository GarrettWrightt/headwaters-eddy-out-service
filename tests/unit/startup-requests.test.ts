import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "../../client/src/lib/queryClient";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("startup requests", () => {
  it("treats an ordinary unauthenticated session as signed out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    expect(await fetchJson("/api/auth/me", { on401: "returnNull" })).toBeNull();
  });

  it("times out stalled requests rather than waiting forever", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })));
    const pending = expect(fetchJson("/api/auth/me")).rejects.toThrow("connection timed out");
    await vi.advanceTimersByTimeAsync(12_000);
    await pending;
  });

  it("reports server errors rather than silently treating them as signed out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Session service unavailable" }), { status: 503 })));
    await expect(fetchJson("/api/auth/me", { on401: "returnNull" })).rejects.toThrow("Session service unavailable");
  });

  it("keeps the deadline active while the response body is stalled", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url, init) => Promise.resolve({
      ok: true,
      status: 200,
      json: () => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    })));
    const pending = expect(fetchJson("/api/app-config")).rejects.toThrow("connection timed out");
    await vi.advanceTimersByTimeAsync(12_000);
    await pending;
  });
});
