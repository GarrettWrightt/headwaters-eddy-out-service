import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const stripeCtor = vi.fn();
class FakeStripe {
  static API_VERSION = "2024-09-30";
  static LatestApiVersion = "2024-09-30";
  apiKey: string;
  constructor(key: string, opts?: unknown) {
    this.apiKey = key;
    stripeCtor(key, opts);
  }
}

const stripeSyncCtor = vi.fn();
class FakeStripeSync {
  constructor(opts: unknown) {
    stripeSyncCtor(opts);
  }
}

vi.mock("stripe", () => ({ default: FakeStripe }));
vi.mock("stripe-replit-sync", () => ({ StripeSync: FakeStripeSync }));

const env = process.env;

beforeEach(() => {
  vi.resetModules();
  process.env = {
    ...env,
    REPLIT_CONNECTORS_HOSTNAME: "connectors.test",
    REPL_IDENTITY: "id-token",
    DATABASE_URL: "postgres://test",
  };
  delete process.env.WEB_REPL_RENEWAL;
  delete process.env.REPLIT_DEPLOYMENT;
  stripeCtor.mockClear();
  stripeSyncCtor.mockClear();
});

afterEach(() => {
  process.env = env;
});

function mockFetch(body: unknown) {
  globalThis.fetch = vi.fn(async () =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
  ) as unknown as typeof fetch;
}

describe("stripeClient credentials resolution", () => {
  it("getStripePublishableKey returns the key and uses development env by default", async () => {
    mockFetch({
      items: [{ settings: { publishable: "pk_dev_xyz", secret: "sk_dev_xyz" } }],
    });
    const mod = await import("../../server/stripeClient");
    const key = await mod.getStripePublishableKey();
    expect(key).toBe("pk_dev_xyz");
    const calledUrl = (globalThis.fetch as any).mock.calls[0][0] as string;
    expect(calledUrl).toContain("connectors.test");
    expect(calledUrl).toContain("connector_names=stripe");
    expect(calledUrl).toContain("environment=development");
  });

  it("getStripeSecretKey switches to production environment when REPLIT_DEPLOYMENT=1", async () => {
    process.env.REPLIT_DEPLOYMENT = "1";
    mockFetch({
      items: [{ settings: { publishable: "pk_live_x", secret: "sk_live_x" } }],
    });
    const mod = await import("../../server/stripeClient");
    const key = await mod.getStripeSecretKey();
    expect(key).toBe("sk_live_x");
    const calledUrl = (globalThis.fetch as any).mock.calls[0][0] as string;
    expect(calledUrl).toContain("environment=production");
  });

  it("getUncachableStripeClient builds a Stripe client with the secret key", async () => {
    mockFetch({
      items: [{ settings: { publishable: "pk_x", secret: "sk_x" } }],
    });
    const mod = await import("../../server/stripeClient");
    const client = await mod.getUncachableStripeClient();
    expect(client).toBeInstanceOf(FakeStripe);
    expect(stripeCtor).toHaveBeenCalledWith("sk_x", expect.objectContaining({ apiVersion: expect.any(String) }));
  });

  it("uses WEB_REPL_RENEWAL token when REPL_IDENTITY is unset", async () => {
    delete process.env.REPL_IDENTITY;
    process.env.WEB_REPL_RENEWAL = "renewal-token";
    mockFetch({
      items: [{ settings: { publishable: "pk", secret: "sk" } }],
    });
    const mod = await import("../../server/stripeClient");
    await mod.getStripePublishableKey();
    const headers = (globalThis.fetch as any).mock.calls[0][1].headers;
    expect(headers["X-Replit-Token"]).toBe("depl renewal-token");
  });

  it("throws a clear error when no Replit token is available", async () => {
    delete process.env.REPL_IDENTITY;
    delete process.env.WEB_REPL_RENEWAL;
    const mod = await import("../../server/stripeClient");
    await expect(mod.getStripePublishableKey()).rejects.toThrow(/X-Replit-Token not found/);
  });

  it("throws when the connector returns no Stripe connection", async () => {
    mockFetch({ items: [] });
    const mod = await import("../../server/stripeClient");
    await expect(mod.getStripeSecretKey()).rejects.toThrow(/Stripe .* connection not found/);
  });

  it("throws when connection settings are incomplete", async () => {
    mockFetch({ items: [{ settings: { publishable: "pk", secret: "" } }] });
    const mod = await import("../../server/stripeClient");
    await expect(mod.getStripePublishableKey()).rejects.toThrow(/connection not found/);
  });

  it("getStripeSync caches the constructed StripeSync instance", async () => {
    mockFetch({
      items: [{ settings: { publishable: "pk", secret: "sk_cache" } }],
    });
    const mod = await import("../../server/stripeClient");
    const a = await mod.getStripeSync();
    const b = await mod.getStripeSync();
    expect(a).toBe(b);
    expect(stripeSyncCtor).toHaveBeenCalledTimes(1);
    expect(stripeSyncCtor).toHaveBeenCalledWith(
      expect.objectContaining({ stripeSecretKey: "sk_cache" })
    );
  });
});
