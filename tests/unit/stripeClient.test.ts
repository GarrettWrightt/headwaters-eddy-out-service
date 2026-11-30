import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const stripeCtor = vi.fn();
class FakeStripe {
  static API_VERSION = "2024-09-30";
  apiKey: string;
  constructor(key: string, opts?: unknown) {
    this.apiKey = key;
    stripeCtor(key, opts);
  }
}

vi.mock("stripe", () => ({ default: FakeStripe }));

const env = process.env;

beforeEach(() => {
  vi.resetModules();
  process.env = { ...env, STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_PUBLISHABLE_KEY: "pk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" };
  stripeCtor.mockClear();
});

afterEach(() => {
  process.env = env;
});

describe("stripeClient credentials from environment", () => {
  it("returns the publishable, secret and webhook keys from env", async () => {
    const mod = await import("../../server/stripeClient");
    expect(await mod.getStripePublishableKey()).toBe("pk_test_abc");
    expect(await mod.getStripeSecretKey()).toBe("sk_test_abc");
    expect(mod.getStripeWebhookSecret()).toBe("whsec_abc");
    expect(mod.isStripeConfigured()).toBe(true);
  });

  it("builds a Stripe client with the secret key and reuses it", async () => {
    const mod = await import("../../server/stripeClient");
    const a = await mod.getUncachableStripeClient();
    const b = await mod.getUncachableStripeClient();
    expect(a).toBeInstanceOf(FakeStripe);
    expect(a).toBe(b);
    expect(stripeCtor).toHaveBeenCalledTimes(1);
    expect(stripeCtor).toHaveBeenCalledWith("sk_test_abc", expect.objectContaining({ apiVersion: expect.any(String) }));
  });

  it("rebuilds the client when the secret key changes", async () => {
    const mod = await import("../../server/stripeClient");
    await mod.getUncachableStripeClient();
    process.env.STRIPE_SECRET_KEY = "sk_test_rotated";
    await mod.getUncachableStripeClient();
    expect(stripeCtor).toHaveBeenLastCalledWith("sk_test_rotated", expect.anything());
  });

  it("throws a clear error naming the missing variable", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PUBLISHABLE_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const mod = await import("../../server/stripeClient");
    expect(mod.isStripeConfigured()).toBe(false);
    await expect(mod.getUncachableStripeClient()).rejects.toThrow(/STRIPE_SECRET_KEY is not set/);
    await expect(mod.getStripePublishableKey()).rejects.toThrow(/STRIPE_PUBLISHABLE_KEY is not set/);
    expect(() => mod.getStripeWebhookSecret()).toThrow(/STRIPE_WEBHOOK_SECRET is not set/);
  });
});
