import { describe, it, expect, vi, beforeEach } from "vitest";
import { PLAN_TIERS } from "../../shared/plan-tiers";

const constructEvent = vi.fn((payload: Buffer, _sig: string, _secret: string) => JSON.parse(payload.toString()));
const subRetrieve = vi.fn();
const fakeStripe = { webhooks: { constructEvent }, subscriptions: { retrieve: subRetrieve } };

const storage = {
  getOrganizationByStripeCustomerId: vi.fn(),
  updateOrganizationStripe: vi.fn(),
};

vi.mock("../../server/stripeClient", () => ({
  getUncachableStripeClient: vi.fn(async () => fakeStripe),
  getStripeWebhookSecret: () => "whsec_test",
}));
vi.mock("../../server/storage", () => ({ storage }));

/** Make subscriptions.retrieve return an active subscription whose product carries `tier`. */
function setTier(tier: string | undefined) {
  subRetrieve.mockResolvedValue({
    status: "active",
    items: { data: [{ price: { product: { metadata: tier ? { tier } : {} } } }] },
  });
}

beforeEach(() => {
  constructEvent.mockClear();
  subRetrieve.mockReset();
  storage.getOrganizationByStripeCustomerId.mockReset();
  storage.updateOrganizationStripe.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function ev(type: string, data: unknown): any {
  return { type, data: { object: data } } as any;
}

describe("WebhookHandlers.processWebhook", () => {
  it("rejects non-Buffer payloads with a clear error", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await expect(
      WebhookHandlers.processWebhook("string-payload" as unknown as Buffer, "sig")
    ).rejects.toThrow(/Payload must be a Buffer/);
  });

  it("verifies the signature and then dispatches handleEvent", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    const payload = Buffer.from(
      JSON.stringify(ev("checkout.session.completed", { customer: "cus_X", subscription: "sub_X" }))
    );
    storage.getOrganizationByStripeCustomerId.mockResolvedValue(undefined);
    await WebhookHandlers.processWebhook(payload, "sig");
    expect(constructEvent).toHaveBeenCalledWith(payload, "sig", "whsec_test");
    expect(storage.getOrganizationByStripeCustomerId).toHaveBeenCalledWith("cus_X");
  });

  it("rejects payloads whose signature does not verify", async () => {
    constructEvent.mockImplementationOnce(() => { throw new Error("No signatures found matching the expected signature"); });
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await expect(WebhookHandlers.processWebhook(Buffer.from("{}"), "bad")).rejects.toThrow(/signature/);
  });

  it("swallows org-update errors after a verified event so delivery still 200s", async () => {
    storage.getOrganizationByStripeCustomerId.mockRejectedValue(new Error("db down"));
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    const payload = Buffer.from(JSON.stringify(ev("invoice.payment_failed", { customer: "cus_1" })));
    await expect(WebhookHandlers.processWebhook(payload, "sig")).resolves.toBeUndefined();
  });
});

describe("WebhookHandlers.handleEvent", () => {
  it("checkout.session.completed activates org and syncs plan tier", async () => {
    const org = { id: "org_1" };
    storage.getOrganizationByStripeCustomerId.mockResolvedValue(org);
    storage.updateOrganizationStripe.mockResolvedValue(org);
    setTier(PLAN_TIERS.CONFLUENCE);

    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("checkout.session.completed", { customer: "cus_1", subscription: { id: "sub_1" } })
    );
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_1", {
      stripeSubscriptionId: "sub_1",
      subscriptionStatus: "active",
    });

    // Plan tier sync should also fire and set the tier
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_1", { planTier: PLAN_TIERS.CONFLUENCE });
  });

  it("checkout.session.completed is a no-op if customer or subscription missing", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("checkout.session.completed", { customer: null, subscription: null })
    );
    expect(storage.getOrganizationByStripeCustomerId).not.toHaveBeenCalled();
  });

  it("checkout.session.completed is a no-op if org is unknown", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue(undefined);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("checkout.session.completed", { customer: "cus_x", subscription: "sub_x" })
    );
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });

  it("customer.subscription.updated mirrors status to org", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue({ id: "org_2" });
    storage.updateOrganizationStripe.mockResolvedValue({});
    setTier(undefined);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.updated", {
        id: "sub_2",
        customer: "cus_2",
        status: "active",
      })
    );
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_2", {
      stripeSubscriptionId: "sub_2",
      subscriptionStatus: "active",
    });
  });

  it("customer.subscription.created also syncs plan tier", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue({ id: "org_3" });
    storage.updateOrganizationStripe.mockResolvedValue({});
    setTier("professional");
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.created", { id: "sub_3", customer: "cus_3", status: "trialing" })
    );
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_3", { planTier: "professional" });
  });

  it("customer.subscription.deleted downgrades org to free", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue({ id: "org_4" });
    storage.updateOrganizationStripe.mockResolvedValue({});
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.deleted", { id: "sub_4", customer: "cus_4" })
    );
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_4", {
      subscriptionStatus: "canceled",
      planTier: PLAN_TIERS.FREE,
    });
  });

  it("invoice.payment_failed marks the org past_due", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue({ id: "org_5" });
    storage.updateOrganizationStripe.mockResolvedValue({});
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("invoice.payment_failed", { customer: "cus_5" })
    );
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_5", {
      subscriptionStatus: "past_due",
    });
  });

  it("ignores unknown event types", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(ev("ping" as any, {}));
    expect(storage.getOrganizationByStripeCustomerId).not.toHaveBeenCalled();
  });

  it("checkout.session.completed handles object-form customer/subscription refs", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue({ id: "org_obj" });
    storage.updateOrganizationStripe.mockResolvedValue({});
    setTier(undefined);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("checkout.session.completed", {
        customer: { id: "cus_obj" },
        subscription: { id: "sub_obj" },
      })
    );
    expect(storage.getOrganizationByStripeCustomerId).toHaveBeenCalledWith("cus_obj");
  });

  it("customer.subscription.updated is a no-op when customer is missing", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.updated", { id: "sub_x", customer: null, status: "active" })
    );
    expect(storage.getOrganizationByStripeCustomerId).not.toHaveBeenCalled();
  });

  it("customer.subscription.updated is a no-op when org is unknown", async () => {
    storage.getOrganizationByStripeCustomerId.mockResolvedValue(undefined);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.updated", { id: "sub_x", customer: "cus_x", status: "active" })
    );
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });

  it("customer.subscription.deleted is a no-op when customer or org is missing", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.deleted", { id: "sub_x", customer: null })
    );
    expect(storage.getOrganizationByStripeCustomerId).not.toHaveBeenCalled();

    storage.getOrganizationByStripeCustomerId.mockResolvedValue(undefined);
    await WebhookHandlers.handleEvent(
      ev("customer.subscription.deleted", { id: "sub_x", customer: "cus_x" })
    );
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });

  it("invoice.payment_failed is a no-op when customer or org is missing", async () => {
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.handleEvent(
      ev("invoice.payment_failed", { customer: null })
    );
    expect(storage.getOrganizationByStripeCustomerId).not.toHaveBeenCalled();

    storage.getOrganizationByStripeCustomerId.mockResolvedValue(undefined);
    await WebhookHandlers.handleEvent(
      ev("invoice.payment_failed", { customer: "cus_x" })
    );
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });
});

describe("WebhookHandlers.syncOrgPlanTier", () => {
  it("updates planTier when the Stripe product carries a tier in metadata", async () => {
    storage.updateOrganizationStripe.mockResolvedValue({});
    setTier(PLAN_TIERS.CONFLUENCE);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.syncOrgPlanTier("org_a", "sub_a");
    expect(storage.updateOrganizationStripe).toHaveBeenCalledWith("org_a", { planTier: PLAN_TIERS.CONFLUENCE });
  });

  it("does nothing when metadata lacks a tier", async () => {
    setTier(undefined);
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await WebhookHandlers.syncOrgPlanTier("org_a", "sub_a");
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });

  it("warns but does not throw when the Stripe lookup fails", async () => {
    subRetrieve.mockRejectedValue(new Error("stripe down"));
    const { WebhookHandlers } = await import("../../server/webhookHandlers");
    await expect(WebhookHandlers.syncOrgPlanTier("org_a", "sub_a")).resolves.toBeUndefined();
    expect(storage.updateOrganizationStripe).not.toHaveBeenCalled();
  });
});
