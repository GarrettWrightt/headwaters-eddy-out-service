/**
 * Broad integration tests across many route handlers, intended to push
 * server/routes.ts coverage upward. Uses the in-memory mock storage and a
 * passport-backed Express app, mirroring the pattern in auth.test.ts.
 *
 * The focus is on exercising every reasonable success/failure path on:
 *   - team / invitations
 *   - organization branding
 *   - clients (extra branches)
 *   - projects (extra branches)
 *   - emission factors / entries / verification
 *   - audit logs / export
 *   - documents / reduction targets
 *   - billing
 *   - misc auth helpers (verify-email, onboarding, dismiss-welcome)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import session from "express-session";
import request from "supertest";
import { createMockStorage } from "./mock-storage";
import type { IStorage } from "../../server/storage";
import { PLAN_TIERS } from "../../shared/plan-tiers";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface User {
      id: string;
    }
  }
}

vi.mock("../../server/email", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
  sendInvitationEmail: vi.fn().mockResolvedValue(true),
  sendVerificationStatusChangeEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/pdf-analyzer", () => ({
  analyzePDFBuffer: vi.fn(),
  analyzePDFText: vi.fn(),
}));

vi.mock("../../server/pdf-parse-compat", () => ({
  parsePDF: vi.fn(),
}));

const assistantReply = vi.fn().mockResolvedValue("Scope 1 covers direct emissions you own or control.");
vi.mock("../../server/assistant", () => ({
  getAssistantReply: (...args: any[]) => assistantReply(...args),
}));

const fakeStripeClient = {
  customers: {
    create: vi.fn().mockResolvedValue({ id: "cus_test" }),
  },
  checkout: {
    sessions: {
      create: vi.fn().mockResolvedValue({ url: "https://stripe.example/checkout", id: "cs_test" }),
    },
  },
  billingPortal: {
    sessions: {
      create: vi.fn().mockResolvedValue({ url: "https://stripe.example/portal" }),
    },
  },
  subscriptions: {
    retrieve: vi.fn().mockResolvedValue({
      status: "active",
      current_period_end: Math.floor(Date.now() / 1000) + 86400,
      cancel_at_period_end: false,
      items: { data: [{ price: { id: "price_pro" } }] },
    }),
  },
};

vi.mock("../../server/stripeClient", () => {
  return {
    getUncachableStripeClient: vi.fn().mockResolvedValue(fakeStripeClient),
    getStripePublishableKey: vi.fn().mockResolvedValue("pk_test_dummy"),
    getStripeSecretKey: vi.fn().mockResolvedValue("sk_test_dummy"),
    getStripeSync: vi.fn().mockResolvedValue({}),
  };
});

let mockStorage: IStorage;

vi.mock("../../server/storage", () => ({
  get storage() {
    return mockStorage;
  },
}));

const { registerRoutes } = await import("../../server/routes");
const { hashPassword, comparePasswords } = await import("../../server/auth");

async function buildApp(storage: IStorage) {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test-secret", resave: false, saveUninitialized: false }));

  // Use a per-app Passport instance instead of the module-level singleton so
  // that re-registering serializeUser / deserializeUser between tests does not
  // accumulate stale closures on a global passport.
  const passportMod = await import("passport");
  const { default: LocalStrategy } = await import("passport-local");
  const passport = new (passportMod as any).Passport();

  passport.use(
    "local",
    new LocalStrategy(async (username, password, done) => {
      try {
        const user = await storage.getUserByUsername(username);
        if (!user) return done(null, false, { message: "Invalid credentials" });
        const valid = await comparePasswords(password, user.password);
        if (!valid) return done(null, false, { message: "Invalid credentials" });
        done(null, user);
      } catch (e) {
        done(e);
      }
    })
  );

  passport.serializeUser((user: Express.User, done: any) => done(null, user.id));
  passport.deserializeUser(async (id: string, done: any) => {
    try {
      const user = await storage.getUser(id);
      done(null, user ?? false);
    } catch (e) {
      done(e);
    }
  });

  app.use(passport.initialize());
  app.use(passport.session());

  const http = await import("http");
  const server = http.createServer(app);
  await registerRoutes(server, app);
  return app;
}

interface AdminAgentState {
  app: express.Express;
  agent: ReturnType<typeof request.agent>;
  user: any;
  orgId: string;
}

async function bootAsAdmin(): Promise<AdminAgentState> {
  const app = await buildApp(mockStorage);
  const agent = request.agent(app);
  const username = `admin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const reg = await agent.post("/api/auth/register").send({
    username,
    password: "Password123!",
    userType: "consultant",
    agreedToTerms: true,
  });
  expect(reg.status).toBe(201);
  const orgId = reg.body.organizationId;
  // Mark org as having an active paid plan so requireActiveSubscription passes.
  await (mockStorage as any).updateOrganizationStripe(orgId, {
    subscriptionStatus: "active",
    planTier: PLAN_TIERS.CONFLUENCE,
  });
  // Mark email as verified so any email gating passes.
  await mockStorage.updateUser(reg.body.id, { emailVerified: true } as any);
  return { app, agent, user: reg.body, orgId };
}

beforeEach(() => {
  mockStorage = createMockStorage();
});

describe("Health & misc", () => {
  it("GET /api/health returns ok", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /api/billing/publishable-key returns whatever is configured", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/billing/publishable-key");
    expect(res.status).toBe(200);
    // publishableKey may be null in test env
    expect(res.body).toHaveProperty("publishableKey");
  });

  it("GET /api/billing/plans returns the plan list", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/billing/plans");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body) || typeof res.body === "object").toBe(true);
  });
});

describe("Settings: notifications", () => {
  it("GET /api/settings/notifications returns defaults", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/settings/notifications");
    expect(res.status).toBe(200);
    expect(typeof res.body.verificationStatusChange).toBe("boolean");
    expect(typeof res.body.reportGenerated).toBe("boolean");
  });

  it("PATCH /api/settings/notifications validates booleans", async () => {
    const { agent } = await bootAsAdmin();
    const bad = await agent
      .patch("/api/settings/notifications")
      .send({ verificationStatusChange: "yes", reportGenerated: true });
    expect(bad.status).toBe(400);
  });

  it("PATCH /api/settings/notifications updates valid prefs", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .patch("/api/settings/notifications")
      .send({ verificationStatusChange: false, reportGenerated: false });
    expect(res.status).toBe(200);
    expect(res.body.verificationStatusChange).toBe(false);
    expect(res.body.reportGenerated).toBe(false);
  });
});

describe("Auth: dismiss-welcome / onboarding / verify-email", () => {
  it("POST /api/auth/dismiss-welcome marks the user as having seen the welcome", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.post("/api/auth/dismiss-welcome");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(user.id);
    expect(res.body.hasSeenWelcome).toBe(true);
  });

  it("POST /api/auth/onboarding/report-done sets onboardingReportDoneAt", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.post("/api/auth/onboarding/report-done");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(user.id);
    expect(res.body.onboardingReportDoneAt).not.toBeNull();
  });

  it("POST /api/auth/onboarding/dismiss sets onboardingDismissedAt", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.post("/api/auth/onboarding/dismiss");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(user.id);
    expect(res.body.onboardingDismissedAt).not.toBeNull();
  });

  it("GET /api/auth/verify-email rejects an unknown token with 400", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/auth/verify-email?token=nope");
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid|expired/i);
  });

  it("GET /api/auth/verify-email rejects a missing token with 400", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/auth/verify-email");
    expect(res.status).toBe(400);
  });

  it("POST /api/auth/resend-verification 400s when the user is already verified", async () => {
    // bootAsAdmin marks the admin user as emailVerified=true, so the route
    // takes the "already verified" branch and returns 400 deterministically.
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/auth/resend-verification");
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already verified/i);
  });
});

describe("Team & invitations", () => {
  it("GET /api/team/members returns the admin", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.get("/api/team/members");
    expect(res.status).toBe(200);
    expect(res.body.find((m: any) => m.id === user.id)).toBeTruthy();
  });

  it("GET /api/team/org returns the org", async () => {
    const { agent, orgId } = await bootAsAdmin();
    const res = await agent.get("/api/team/org");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(orgId);
  });

  it("POST /api/team/invite creates an invitation", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .post("/api/team/invite")
      .send({ email: "newperson@example.com", role: "editor" });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe("newperson@example.com");
    expect(res.body.token).toBeTruthy();
  });

  it("POST /api/team/invite rejects invalid email", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .post("/api/team/invite")
      .send({ email: "not-an-email", role: "editor" });
    expect(res.status).toBe(400);
  });

  it("GET /api/team/invitations lists pending invites", async () => {
    const { agent } = await bootAsAdmin();
    await agent
      .post("/api/team/invite")
      .send({ email: "p1@example.com", role: "viewer" });
    const res = await agent.get("/api/team/invitations");
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });

  it("DELETE /api/team/invitations/:id removes a pending invite", async () => {
    const { agent } = await bootAsAdmin();
    const created = await agent
      .post("/api/team/invite")
      .send({ email: "p2@example.com", role: "viewer" });
    const del = await agent.delete(`/api/team/invitations/${created.body.id}`);
    expect(del.status).toBe(204);
  });

  it("DELETE /api/team/invitations/:id 404s on unknown invite", async () => {
    const { agent } = await bootAsAdmin();
    const del = await agent.delete("/api/team/invitations/missing-id");
    expect(del.status).toBe(404);
  });

  it("PATCH /api/team/members/:id rejects self-edit", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent
      .patch(`/api/team/members/${user.id}`)
      .send({ role: "viewer" });
    expect(res.status).toBe(403);
  });

  it("PATCH /api/team/members/:id rejects unknown user", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .patch("/api/team/members/non-existent")
      .send({ role: "viewer" });
    expect(res.status).toBe(404);
  });

  it("DELETE /api/team/members/:id rejects self", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.delete(`/api/team/members/${user.id}`);
    expect(res.status).toBe(400);
  });

  it("GET /api/team/invite/:token validates a real token", async () => {
    const { agent } = await bootAsAdmin();
    const inv = await agent
      .post("/api/team/invite")
      .send({ email: "p3@example.com", role: "viewer" });
    const app = await buildApp(mockStorage);
    const res = await request(app).get(`/api/team/invite/${inv.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("p3@example.com");
    expect(res.body.role).toBe("viewer");
  });

  it("GET /api/team/invite/:token rejects an unknown token with 404", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/team/invite/nope");
    expect(res.status).toBe(404);
  });
});

describe("Organization branding", () => {
  it("GET /api/organizations/branding returns the org's branding", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/organizations/branding");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("name");
  });

  it("PATCH /api/organizations/branding updates fields (requires mainstream plan)", async () => {
    const { agent, orgId } = await bootAsAdmin();
    await (mockStorage as any).updateOrganizationStripe(orgId, { planTier: PLAN_TIERS.MAINSTREAM });
    const res = await agent
      .patch("/api/organizations/branding")
      .send({ firmName: "New Firm", reportPreparer: "Jane Doe" });
    expect(res.status).toBe(200);
    expect(res.body.firmName).toBe("New Firm");
  });

  it("DELETE /api/organizations/logo clears the org logo and returns 200", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.delete("/api/organizations/logo");
    expect(res.status).toBe(200);
    expect(res.body.logoUrl).toBeNull();
  });
});

describe("Clients (extra branches)", () => {
  it("POST /api/clients validates required fields", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/clients").send({});
    expect(res.status).toBe(400);
  });

  it("POST /api/clients creates a client and returns 201", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .post("/api/clients")
      .send({ name: "Test Co", industry: "Tech" });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Test Co");
  });

  it("DELETE /api/clients/:id 404s for unknown id", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.delete("/api/clients/no-such-id");
    expect(res.status).toBe(404);
  });

  it("DELETE /api/clients/:id removes a client without projects (204)", async () => {
    const { agent, orgId } = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "X", organizationId: orgId } as any);
    const res = await agent.delete(`/api/clients/${c.id}`);
    expect(res.status).toBe(204);
  });
});

describe("Projects (extra branches)", () => {
  async function withClient(state: AdminAgentState) {
    return mockStorage.createClient({ name: "ClientCo", organizationId: state.orgId } as any);
  }

  it("POST /api/projects validates required fields", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/projects").send({ name: "x" });
    expect(res.status).toBe(400);
  });

  it("POST /api/projects creates a project", async () => {
    const state = await bootAsAdmin();
    const c = await withClient(state);
    const res = await state.agent.post("/api/projects").send({
      name: "P1",
      clientId: c.id,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    });
    expect(res.status).toBe(201);
  });

  it("GET /api/projects/:id returns 404 for unknown", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/projects/missing");
    expect(res.status).toBe(404);
  });

  it("PATCH /api/projects/:id updates fields", async () => {
    const state = await bootAsAdmin();
    const c = await withClient(state);
    const proj = await mockStorage.createProject({
      name: "Original",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent
      .patch(`/api/projects/${proj.id}`)
      .send({ name: "Updated" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Updated");
  });

  it("DELETE /api/projects/:id removes the project", async () => {
    const state = await bootAsAdmin();
    const c = await withClient(state);
    const proj = await mockStorage.createProject({
      name: "Doomed",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.delete(`/api/projects/${proj.id}`);
    expect(res.status).toBe(204);
  });

  it("PATCH /api/projects/:id/report-settings updates settings", async () => {
    const state = await bootAsAdmin();
    const c = await withClient(state);
    const proj = await mockStorage.createProject({
      name: "P-RS",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent
      .patch(`/api/projects/${proj.id}/report-settings`)
      .send({ reportTitle: "My GHG Report", preparerName: "Jane" });
    expect(res.status).toBe(200);
  });

  it("PATCH /api/projects/:id/report-settings 403s on unknown project", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .patch("/api/projects/unknown/report-settings")
      .send({ reportTitle: "x" });
    expect(res.status).toBe(403);
  });
});

describe("Emission factors / entries / verification", () => {
  it("GET /api/emission-factors returns an array", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/emission-factors");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("GET /api/emission-factors 403s when the user has no org (no cross-tenant leak)", async () => {
    const { agent, user } = await bootAsAdmin();
    await mockStorage.updateUser(user.id, { organizationId: null } as any);
    const res = await agent.get("/api/emission-factors");
    expect(res.status).toBe(403);
  });

  it("POST /api/emission-factors creates a custom factor (201)", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/emission-factors").send({
      category: "Custom Fuel",
      scope: 1,
      activityType: "Biogas combustion",
      unit: "m3",
      co2eFactor: 0.21,
      source: "Internal study",
    });
    expect(res.status).toBe(201);
    expect(res.body.isCustom).toBe(true);
    expect(res.body.co2eFactor).toBe(0.21);
    expect(res.body.organizationId).toBeTruthy();
  });

  it("POST /api/emission-factors rejects an invalid payload (400)", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/emission-factors").send({
      category: "",
      scope: 1,
      activityType: "x",
      unit: "kg",
      co2eFactor: -5,
      source: "",
    });
    expect(res.status).toBe(400);
  });

  it("GET /api/emission-factors includes the org's custom factors", async () => {
    const { agent } = await bootAsAdmin();
    await agent.post("/api/emission-factors").send({
      category: "Custom Fuel",
      scope: 2,
      activityType: "Green tariff electricity",
      unit: "kWh",
      co2eFactor: 0.05,
      source: "Supplier disclosure",
    });
    const res = await agent.get("/api/emission-factors");
    expect(res.status).toBe(200);
    expect(res.body.some((f: any) => f.activityType === "Green tariff electricity" && f.isCustom)).toBe(true);
  });

  it("DELETE /api/emission-factors/:id removes an owned custom factor (204)", async () => {
    const { agent } = await bootAsAdmin();
    const created = await agent.post("/api/emission-factors").send({
      category: "Custom Fuel",
      scope: 1,
      activityType: "Temporary factor",
      unit: "L",
      co2eFactor: 2.5,
      source: "Internal",
    });
    const del = await agent.delete(`/api/emission-factors/${created.body.id}`);
    expect(del.status).toBe(204);
    const list = await agent.get("/api/emission-factors");
    expect(list.body.some((f: any) => f.id === created.body.id)).toBe(false);
  });

  it("DELETE /api/emission-factors/:id 404s for a non-existent custom factor", async () => {
    const { agent } = await bootAsAdmin();
    const del = await agent.delete("/api/emission-factors/does-not-exist");
    expect(del.status).toBe(404);
  });

  it("POST /api/assistant/chat returns a reply", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/assistant/chat").send({
      messages: [{ role: "user", content: "What is Scope 1?" }],
    });
    expect(res.status).toBe(200);
    expect(typeof res.body.reply).toBe("string");
    expect(res.body.reply.length).toBeGreaterThan(0);
  });

  it("POST /api/assistant/chat validates the payload (400)", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/assistant/chat").send({ messages: [] });
    expect(res.status).toBe(400);
  });

  it("POST /api/assistant/chat 503s when the assistant throws", async () => {
    const { agent } = await bootAsAdmin();
    assistantReply.mockRejectedValueOnce(new Error("upstream down"));
    const res = await agent.post("/api/assistant/chat").send({
      messages: [{ role: "user", content: "hello" }],
    });
    expect(res.status).toBe(503);
  });

  it("POST /api/emission-entries validates payload", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/emission-entries").send({});
    expect(res.status).toBe(400);
  });

  it("POST /api/emission-entries creates with custom factor", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "CC", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "P-E",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.post("/api/emission-entries").send({
      projectId: proj.id,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Test entry",
      activityData: 100,
      activityUnit: "kWh",
      customEmissionFactor: 0.5,
      customFactorSource: "EPA",
    });
    expect(res.status).toBe(201);
    expect(res.body.totalCo2e).toBeGreaterThan(0);
  });

  it("PATCH /api/emission-entries/:id 404s on missing", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .patch("/api/emission-entries/no-id")
      .send({ verificationStatus: "internal_review" });
    expect(res.status).toBe(404);
  });

  it("PATCH /api/emission-entries/:id/verify rejects invalid status", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "Q", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "P-V",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const entry = await mockStorage.createEmissionEntry({
      projectId: proj.id,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "v",
      activityData: 1,
      activityUnit: "kWh",
    } as any);
    const bad = await state.agent
      .patch(`/api/emission-entries/${entry.id}/verify`)
      .send({ verificationStatus: "bogus" });
    expect(bad.status).toBe(400);
  });

  it("PATCH /api/emission-entries/:id/verify 404s on missing entry", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .patch("/api/emission-entries/missing/verify")
      .send({ verificationStatus: "internal_review" });
    expect(res.status).toBe(404);
  });

  it("DELETE /api/emission-entries/:id removes the entry", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "R", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "P-D",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const entry = await mockStorage.createEmissionEntry({
      projectId: proj.id,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "x",
      activityData: 1,
      activityUnit: "kWh",
    } as any);
    const res = await state.agent.delete(`/api/emission-entries/${entry.id}`);
    expect(res.status).toBe(204);
  });

  it("DELETE /api/emission-entries/:id 404s on missing entry", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.delete("/api/emission-entries/missing");
    expect(res.status).toBe(404);
  });

  it("POST /api/emission-entries bulk: imports multiple entries and returns imported count", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "BulkCo", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "Bulk-P",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.post("/api/emission-entries/bulk").send({
      entries: [
        {
          projectId: proj.id,
          scope: 1,
          scopeCategory: "stationary_combustion",
          description: "Row 1 – custom factor",
          activityData: 100,
          activityUnit: "kWh",
          customEmissionFactor: 0.4,
          customFactorSource: "EPA",
        },
        {
          projectId: proj.id,
          scope: 2,
          scopeCategory: "purchased_electricity",
          description: "Row 2 – direct CO2e from CSV totalCo2e column",
          activityData: 50000,
          activityUnit: "kWh",
          totalCo2e: 21500,
          customFactorSource: "eGRID 2024",
          dataQuality: "measured",
        },
        {
          projectId: proj.id,
          scope: 3,
          scopeCategory: "cat6_business_travel",
          description: "Row 3 – no factor (must not fabricate zero emissions)",
          activityData: 1,
          activityUnit: "trip",
          dataQuality: "estimated",
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.imported).toBe(2);
    expect(res.body.errors).toHaveLength(1);
    // Row 2 totalCo2e path
    const entries = await mockStorage.getEmissionEntriesByProject(proj.id, state.orgId);
    const row2 = entries.find(e => e.description.includes("direct CO2e"));
    expect(row2?.totalCo2e).toBeCloseTo(21500, 0);
    expect(row2?.factorSnapshot).toMatchObject({ kind: "direct", value: 21500 });
    expect(entries.find(e => e.description.includes("custom factor"))?.factorSnapshot).toMatchObject({ kind: "inline", value: 0.4 });
  });

  it("POST /api/emission-entries bulk: rejects empty entries array", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/emission-entries/bulk").send({ entries: [] });
    expect(res.status).toBe(400);
  });

  it("POST /api/emission-entries bulk: rejects missing entries field", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/emission-entries/bulk").send({});
    expect(res.status).toBe(400);
  });

  it("POST /api/emission-entries bulk: 403s for a project in a different org", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/emission-entries/bulk").send({
      entries: [{
        projectId: "00000000-0000-0000-0000-000000000099",
        scope: 1,
        scopeCategory: "stationary_combustion",
        description: "X",
        activityData: 1,
        activityUnit: "kWh",
      }],
    });
    expect(res.status).toBe(403);
  });

  it("POST /api/emission-entries single: handles totalCo2e field correctly", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "TotalCo2eCo", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "TCO2e-P",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.post("/api/emission-entries").send({
      projectId: proj.id,
      scope: 2,
      scopeCategory: "purchased_electricity",
      description: "Electricity bill",
      activityData: 50000,
      activityUnit: "kWh",
      totalCo2e: 18000,
      customFactorSource: "Utility bill",
      dataQuality: "measured",
    });
    expect(res.status).toBe(201);
    expect(res.body.totalCo2e).toBeCloseTo(18000, 0);
  });
});

describe("Audit logs", () => {
  it("GET /api/audit-logs returns an array", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/audit-logs");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("GET /api/audit-logs/export returns a CSV", async () => {
    const { agent, orgId } = await bootAsAdmin();
    await mockStorage.createAuditLog({
      organizationId: orgId,
      action: "test",
      entityType: "thing",
      entityId: "x",
      notes: "n",
    } as any);
    const res = await agent.get("/api/audit-logs/export");
    expect(res.status).toBe(200);
  });

  it("GET /api/projects/:id/audit-logs returns 403 for unknown project", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/projects/somepid/audit-logs");
    expect(res.status).toBe(403);
  });

  it("GET /api/projects/:id/audit-logs returns logs for owned project", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "AL", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "P-AL", clientId: c.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.get(`/api/projects/${proj.id}/audit-logs`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("Documents & reduction targets", () => {
  it("GET /api/documents returns an array", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/documents");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("GET /api/reduction-targets returns an array", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/reduction-targets");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("POST /api/reduction-targets 403s when projectId is missing or unowned", async () => {
    // The route runs assertProjectOwnership before schema parsing, so an
    // empty body resolves to "project not in your org" -> 403.
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/reduction-targets").send({});
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not found|organization/i);
  });

  it("POST /api/reduction-targets creates a target", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "T", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "PT",
      clientId: c.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.post("/api/reduction-targets").send({
      projectId: proj.id,
      targetYear: "2030",
      baselineYear: "2022",
      baselineEmissions: 10000,
      targetReductionPct: 50,
      methodology: "SBTi",
    });
    expect(res.status).toBe(201);
    expect(res.body.projectId).toBe(proj.id);
    expect(res.body.targetReductionPct).toBe(50);
  });

  it("DELETE /api/reduction-targets/:id 404s on missing target", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.delete("/api/reduction-targets/missing");
    expect(res.status).toBe(404);
  });

  it("DELETE /api/documents/:id 404s on missing document", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.delete("/api/documents/missing");
    expect(res.status).toBe(404);
  });
});

describe("Reports & exports", () => {
  it("GET /api/projects/:id/report 403s on unknown project", async () => {
    // Route returns 403 ("Access denied") rather than 404 to avoid leaking
    // existence of projects from other organizations.
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/projects/missing/report");
    expect(res.status).toBe(403);
  });

  it("GET /api/projects/:id/audit-report 403s on unknown project", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/projects/missing/audit-report");
    expect(res.status).toBe(403);
  });

  it("GET /api/export-all returns data", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/export-all");
    expect(res.status).toBe(200);
  });
});

describe("Billing", () => {
  it("GET /api/billing/subscription returns the subscription shape", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.get("/api/billing/subscription");
    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({
      subscriptionStatus: expect.any(String),
    }));
  });

  it("POST /api/billing/create-checkout-session returns the mocked checkout URL", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent
      .post("/api/billing/create-checkout-session")
      .send({ priceId: "price_starter" });
    expect(res.status).toBe(200);
    expect(res.body.url).toBe("https://stripe.example/checkout");
  });

  it("POST /api/billing/create-checkout-session 400s when priceId is missing", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/billing/create-checkout-session").send({});
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/priceId/i);
  });

  it("POST /api/billing/create-portal-session 400s when the org has no Stripe customer", async () => {
    // bootAsAdmin sets subscriptionStatus=active but does NOT set
    // stripeCustomerId, so the portal route hits the "no customer" branch.
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/billing/create-portal-session").send({});
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/stripe customer/i);
  });
});

describe("Auth: register edge cases", () => {
  it("POST /api/auth/register with invite token: rejects unknown token", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        username: "invitee",
        password: "Password123!",
        userType: "consultant",
        inviteToken: "no-such-token",
        agreedToTerms: true,
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid|expired/i);
  });

  it("POST /api/auth/register: business user auto-creates a company client", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        username: "biz",
        password: "Password123!",
        userType: "business",
        companyName: "Acme Co",
        agreedToTerms: true,
      });
    expect(res.status).toBe(201);
    expect(res.body.companyClientId).toBeDefined();
  });
});

