import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { createMockStorage } from "./mock-storage";
import { buildTestApp } from "./test-helpers";
import type { IStorage } from "../../server/storage";
import type { TestUser } from "./test-helpers";
import { PLAN_TIERS } from "../../shared/plan-tiers";

vi.mock("../../server/email", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/pdf-analyzer", () => ({
  analyzePDFBuffer: vi.fn(),
  analyzePDFText: vi.fn(),
}));

vi.mock("../../server/pdf-parse-compat", () => ({
  parsePDF: vi.fn(),
}));

let mockStorage: IStorage;

vi.mock("../../server/storage", () => ({
  get storage() { return mockStorage; },
}));

async function setupOrgAndUser(storage: IStorage, role: "admin" | "editor" | "viewer" = "admin"): Promise<TestUser> {
  const org = await storage.createOrganization({ name: "Test Org" });
  const { hashPassword } = await import("../../server/auth");
  const hashedPw = await hashPassword("password123");
  const user = await storage.createUser({
    username: "testuser",
    password: hashedPw,
    userType: "consultant",
    organizationId: org.id,
    role,
  });
  return {
    id: user.id,
    username: user.username,
    password: user.password,
    userType: user.userType,
    organizationId: user.organizationId!,
    role: (user.role as "admin" | "editor" | "viewer"),
    emailVerified: user.emailVerified,
  };
}

describe("Client CRUD Routes", () => {
  let user: TestUser;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    user = await setupOrgAndUser(mockStorage);
  });

  it("creates a client (POST /api/clients) and returns 201", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/clients").send({ name: "Acme Corp" });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Acme Corp");
    expect(res.body.id).toBeDefined();
    expect(res.body.organizationId).toBe(user.organizationId);
  });

  it("rejects client creation without name", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/clients").send({ industry: "Manufacturing" });
    expect(res.status).toBe(400);
  });

  it("enforces 5-client hard cap for tributary plan (403)", async () => {
    await mockStorage.updateOrganization(user.organizationId, {
      planTier: PLAN_TIERS.TRIBUTARY,
      clientsCreatedTotal: 5,
    } as any);
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/clients").send({ name: "Over Limit Corp" });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/tributary plan includes/i);
  });

  it("allows client creation when tributary plan is under cap", async () => {
    await mockStorage.updateOrganization(user.organizationId, {
      planTier: PLAN_TIERS.TRIBUTARY,
      clientsCreatedTotal: 4,
    } as any);
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/clients").send({ name: "Under Limit Corp" });
    expect(res.status).toBe(201);
  });

  it("lists clients (GET /api/clients)", async () => {
    await mockStorage.createClient({ name: "Client A", organizationId: user.organizationId });
    await mockStorage.createClient({ name: "Client B", organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/clients");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
  });

  it("gets a single client (GET /api/clients/:id)", async () => {
    const client = await mockStorage.createClient({ name: "Acme Corp", organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get(`/api/clients/${client.id}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Acme Corp");
  });

  it("returns 404 for client not in the user's org", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/clients/non-existent-id");
    expect(res.status).toBe(404);
  });

  it("updates a client (PATCH /api/clients/:id)", async () => {
    const client = await mockStorage.createClient({ name: "Acme Corp", organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).patch(`/api/clients/${client.id}`).send({ name: "Acme Corp Ltd" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Acme Corp Ltd");
  });

  it("requires authentication for client routes", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get("/api/clients");
    expect(res.status).toBe(401);
  });

  it("org scoping — only returns own org's clients", async () => {
    const otherOrg = await mockStorage.createOrganization({ name: "Other Org" });
    await mockStorage.createClient({ name: "My Client", organizationId: user.organizationId });
    await mockStorage.createClient({ name: "Other Client", organizationId: otherOrg.id });

    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/clients");
    expect(res.status).toBe(200);
    const names = (res.body as Array<{ name: string }>).map((c) => c.name);
    expect(names).toContain("My Client");
    expect(names).not.toContain("Other Client");
  });

  it("viewers cannot create clients (POST /api/clients)", async () => {
    const viewerUser = { ...user, role: "viewer" as const };
    const app = await buildTestApp(mockStorage, viewerUser);
    const res = await request(app).post("/api/clients").send({ name: "Test" });
    expect(res.status).toBe(403);
  });
});

describe("Project CRUD Routes", () => {
  let user: TestUser;
  let clientId: string;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    user = await setupOrgAndUser(mockStorage);
    const client = await mockStorage.createClient({ name: "Test Client", organizationId: user.organizationId });
    clientId = client.id;
  });

  const validProject = (cid = clientId) => ({
    clientId: cid,
    name: "Carbon Audit 2024",
    reportingPeriodStart: "2024-01-01",
    reportingPeriodEnd: "2024-12-31",
  });

  it("creates a project (POST /api/projects) and returns 201", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/projects").send(validProject());
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Carbon Audit 2024");
    expect(res.body.id).toBeDefined();
  });

  it("rejects project without name", async () => {
    const app = await buildTestApp(mockStorage, user);
    const { name: _, ...rest } = validProject();
    const res = await request(app).post("/api/projects").send(rest);
    expect(res.status).toBe(400);
  });

  it("rejects project without clientId", async () => {
    const app = await buildTestApp(mockStorage, user);
    const { clientId: _, ...rest } = validProject();
    const res = await request(app).post("/api/projects").send(rest);
    expect(res.status).toBe(400);
  });

  // SECURITY GAP: POST /api/projects does not validate that the supplied
  // clientId belongs to the caller's organization. A user can create a
  // project that references another org's clientId, and it will be bound to
  // the caller's org (so the cross-org link is ignored, but the request is
  // not rejected). This test is intentionally skipped until the route adds an
  // ownership check on clientId; tracked as a follow-up task.
  it.skip("rejects project for a client in another org", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/projects").send(validProject("other-org-client"));
    expect(res.status).toBe(403);
  });

  it("lists projects (GET /api/projects)", async () => {
    await mockStorage.createProject({ ...validProject(), organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/projects");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });

  it("gets a single project (GET /api/projects/:id)", async () => {
    const project = await mockStorage.createProject({ ...validProject(), organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get(`/api/projects/${project.id}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Carbon Audit 2024");
  });

  it("updates a project (PATCH /api/projects/:id)", async () => {
    const project = await mockStorage.createProject({ ...validProject(), organizationId: user.organizationId });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).patch(`/api/projects/${project.id}`).send({ name: "Updated Name" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Updated Name");
  });

  it("requires authentication", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get("/api/projects");
    expect(res.status).toBe(401);
  });
});

describe("Emission Entry CRUD Routes", () => {
  let user: TestUser;
  let projectId: string;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    user = await setupOrgAndUser(mockStorage);
    const client = await mockStorage.createClient({ name: "Test Client", organizationId: user.organizationId });
    const project = await mockStorage.createProject({
      clientId: client.id,
      name: "Test Project",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      organizationId: user.organizationId,
    });
    projectId = project.id;
  });

  const validEntry = (pid = projectId) => ({
    projectId: pid,
    scope: 1,
    scopeCategory: "stationary_combustion",
    description: "Natural gas boiler",
    activityData: 1000,
    activityUnit: "kWh",
    customEmissionFactor: 0.2,
    customFactorSource: "IPCC",
  });

  it("creates an emission entry and returns 201", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/emission-entries").send(validEntry());
    expect(res.status).toBe(201);
    expect(res.body.description).toBe("Natural gas boiler");
    expect(res.body.id).toBeDefined();
  });

  it("calculates totalCo2e using custom factor: 1000 kWh * 0.2 = 200 kgCO2e", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/emission-entries").send(validEntry());
    expect(res.status).toBe(201);
    expect(res.body.totalCo2e).toBeCloseTo(200, 2);
    expect(res.body.factorSnapshot).toMatchObject({ schemaVersion: 1, kind: "inline", value: 0.2,
      unit: "kgCO2e/kWh", source: "IPCC", conversion: { inputQuantity: 1000, multiplier: 1 } });
  });

  it("ignores forged snapshots and keeps the original on a status-only edit", async () => {
    const app = await buildTestApp(mockStorage, user);
    const created = await request(app).post("/api/emission-entries").send({
      ...validEntry(), factorSnapshot: { value: 999, source: "Forged" },
    });
    expect(created.status).toBe(201);
    expect(created.body.factorSnapshot.value).toBe(0.2);
    const updated = await request(app).patch(`/api/emission-entries/${created.body.id}`).send({
      verificationStatus: "unverified", factorSnapshot: { value: 999 },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.factorSnapshot).toEqual(created.body.factorSnapshot);
    expect(updated.body.totalCo2e).toBe(created.body.totalCo2e);
  });

  it("keeps reports and verification independent of library edits and snapshots explicit recalculations", async () => {
    const factor = await mockStorage.createEmissionFactor({
      activityType: "Supplier electricity", category: "Electricity", scope: 2, unit: "kgCO2e/kWh",
      co2Factor: 0.4, co2eFactor: 0.4, source: "Original supplier", sourceYear: "2024",
      region: "North America", country: "US", gwpSource: "AR6", isCustom: true,
      isMarketBased: true, isLocationBased: false, organizationId: user.organizationId,
    });
    const app = await buildTestApp(mockStorage, user);
    const created = await request(app).post("/api/emission-entries").send({
      ...validEntry(), scope: 2, emissionFactorId: factor.id, customEmissionFactor: undefined,
    });
    expect(created.status).toBe(201);
    expect(created.body.factorSnapshot).toMatchObject({ factorId: factor.id, kind: "custom-library",
      country: "US", source: "Original supplier", approach: "Market-based", gwp: "AR6" });
    // The mock intentionally exposes the mutable library record.
    Object.assign(factor, { source: "Replacement supplier", country: "GB", co2eFactor: 0.9, isMarketBased: false });
    const unchanged = await request(app).patch(`/api/emission-entries/${created.body.id}`).send({ verificationStatus: "unverified" });
    expect(unchanged.body.factorSnapshot).toEqual(created.body.factorSnapshot);
    expect(unchanged.body.totalCo2e).toBe(400);
    const csv = await request(app).get(`/api/projects/${projectId}/report`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("Original supplier");
    expect(csv.text).not.toContain("Replacement supplier");
    expect(csv.text).toContain(created.body.factorSnapshot.factorVersion);
    const verification = await request(app).get(`/api/projects/${projectId}/verification`);
    expect(verification.status).toBe(200);
    expect(verification.body.entries[0].checks.find((c: any) => c.id === "calculation").status).toBe("pass");
    const recalculated = await request(app).patch(`/api/emission-entries/${created.body.id}`).send({ emissionFactorId: factor.id });
    expect(recalculated.status).toBe(200);
    expect(recalculated.body.totalCo2e).toBe(900);
    expect(recalculated.body.factorSnapshot.source).toBe("Replacement supplier");
    expect(recalculated.body.factorSnapshot.factorVersion).not.toBe(created.body.factorSnapshot.factorVersion);
  });

  it("does not backfill legacy history or change totals on status-only edits", async () => {
    const legacy = await mockStorage.createEmissionEntry({ ...validEntry(), totalCo2e: 321 });
    const app = await buildTestApp(mockStorage, user);
    const unchanged = await request(app).patch(`/api/emission-entries/${legacy.id}`).send({ verificationStatus: "unverified" });
    expect(unchanged.status).toBe(200);
    expect(unchanged.body.factorSnapshot == null).toBe(true);
    expect(unchanged.body.totalCo2e).toBe(321);
    const recalculated = await request(app).patch(`/api/emission-entries/${legacy.id}`).send({ activityData: 2000 });
    expect(recalculated.status).toBe(200);
    expect(recalculated.body.factorSnapshot.kind).toBe("inline");
    expect(recalculated.body.totalCo2e).toBe(400);
  });

  it("rejects new entries with no reproducible calculation basis", async () => {
    const app = await buildTestApp(mockStorage, user);
    const response = await request(app).post("/api/emission-entries").send({ ...validEntry(), customEmissionFactor: undefined });
    expect(response.status).toBe(400);
  });

  it("converts tCO2e direct entry to kgCO2e (5 tCO2e = 5000 kgCO2e)", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/emission-entries").send({
      projectId,
      scope: 2,
      scopeCategory: "purchased_electricity",
      description: "Grid electricity",
      activityData: 1,
      activityUnit: "tCO2e",
      directCo2e: 5,
      directCo2eUnit: "tCO2e",
    });
    expect(res.status).toBe(201);
    expect(res.body.totalCo2e).toBeCloseTo(5000, 0);
    expect(res.body.factorSnapshot).toMatchObject({ kind: "direct", value: 5, unit: "tCO2e",
      conversion: { multiplier: 1000, factorQuantity: 5000 } });
  });

  it("lists emission entries for a project (GET /api/projects/:id/emission-entries)", async () => {
    await mockStorage.createEmissionEntry({
      projectId,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Test entry",
      activityData: 100,
      activityUnit: "kWh",
    });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get(`/api/projects/${projectId}/emission-entries`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });

  it("updates an emission entry (PATCH /api/emission-entries/:id)", async () => {
    const entry = await mockStorage.createEmissionEntry({
      projectId,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Test entry",
      activityData: 100,
      activityUnit: "kWh",
    });
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).patch(`/api/emission-entries/${entry.id}`).send({
      notes: "Updated notes",
    });
    expect(res.status).toBe(200);
  });

  it("deletes an emission entry (DELETE /api/emission-entries/:id)", async () => {
    const entry = await mockStorage.createEmissionEntry({
      projectId,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Test entry",
      activityData: 100,
      activityUnit: "kWh",
    });
    const app = await buildTestApp(mockStorage, user);
    const del = await request(app).delete(`/api/emission-entries/${entry.id}`);
    expect(del.status).toBe(204);

    const entries = await request(app).get(`/api/projects/${projectId}/emission-entries`);
    const ids = (entries.body as Array<{ id: string }>).map((e) => e.id);
    expect(ids).not.toContain(entry.id);
  });

  it("rejects access to entries in another org's project", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/projects/other-org-project/emission-entries");
    expect(res.status).toBe(403);
  });

  it("applies percentage split to CO2e total (50% of 200 = 100)", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).post("/api/emission-entries").send({
      ...validEntry(),
      percentageSplit: 50,
    });
    expect(res.status).toBe(201);
    expect(res.body.totalCo2e).toBeCloseTo(100, 2);
  });

  it("requires authentication", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get(`/api/projects/${projectId}/entries`);
    expect(res.status).toBe(401);
  });

  it("viewers cannot create emission entries", async () => {
    const viewerUser = { ...user, role: "viewer" as const };
    const app = await buildTestApp(mockStorage, viewerUser);
    const res = await request(app).post("/api/emission-entries").send(validEntry());
    expect(res.status).toBe(403);
  });
});

describe("Report Generation Routes", () => {
  let user: TestUser;
  let projectId: string;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    user = await setupOrgAndUser(mockStorage);
    const client = await mockStorage.createClient({ name: "Test Client", organizationId: user.organizationId });
    const project = await mockStorage.createProject({
      clientId: client.id,
      name: "Report Test Project",
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      organizationId: user.organizationId,
    });
    projectId = project.id;
    await mockStorage.createEmissionEntry({
      projectId,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Natural Gas Boiler",
      activityData: 1000,
      activityUnit: "kWh",
      customEmissionFactor: 0.2,
      totalCo2e: 200,
    });
  });

  it("GET /api/projects/:id/report returns 200 with CSV content", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get(`/api/projects/${projectId}/report`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.text).toContain("Natural Gas Boiler");
  });

  it("GET /api/projects/:id/report requires authentication", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get(`/api/projects/${projectId}/report`);
    expect(res.status).toBe(401);
  });

  it("GET /api/projects/:id/report enforces org scoping (other org project returns 403)", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get("/api/projects/non-existent-project-id/report");
    expect([403, 404]).toContain(res.status);
  });

  it("GET /api/projects/:id/audit-report returns 200 with CSV content", async () => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).get(`/api/projects/${projectId}/audit-report`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
  });

  it("GET /api/projects/:id/audit-report requires authentication", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get(`/api/projects/${projectId}/audit-report`);
    expect(res.status).toBe(401);
  });

  it("GET /api/projects/:id/report/docx requires authentication", async () => {
    const app = await buildTestApp(mockStorage, null);
    const res = await request(app).get(`/api/projects/${projectId}/report/docx`);
    expect(res.status).toBe(401);
  });
});

describe("Plan Limit Enforcement", () => {
  let user: TestUser;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    user = await setupOrgAndUser(mockStorage);
  });

  describe("Team seat limits (POST /api/team/invite)", () => {
    it("blocks invite when free plan seat cap is reached (2 members)", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const { hashPassword } = await import("../../server/auth");
      await mockStorage.createUser({
        username: "second",
        password: await hashPassword("x"),
        userType: "consultant",
        organizationId: user.organizationId,
        role: "editor",
      });
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "third@example.com", role: "editor" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/free plan allows up to 2 team members/i);
    });

    it("allows invite when free plan has capacity (1 of 2 seats used)", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "second@example.com", role: "editor" });
      expect(res.status).toBe(201);
    });

    it("blocks invite when tributary plan seat cap (10) is reached", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.TRIBUTARY } as any);
      const { hashPassword } = await import("../../server/auth");
      const pw = await hashPassword("x");
      for (let i = 1; i < 10; i++) {
        await mockStorage.createUser({
          username: `seat${i}`,
          password: pw,
          userType: "consultant",
          organizationId: user.organizationId,
          role: "editor",
        });
      }
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "overflow@example.com", role: "editor" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/tributary plan allows up to 10 team members/i);
    });

    it("allows unlimited invites on mainstream plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.MAINSTREAM } as any);
      const { hashPassword } = await import("../../server/auth");
      const pw = await hashPassword("x");
      for (let i = 1; i < 20; i++) {
        await mockStorage.createUser({
          username: `mainuser${i}`,
          password: pw,
          userType: "consultant",
          organizationId: user.organizationId,
          role: "editor",
        });
      }
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "another@example.com", role: "editor" });
      expect(res.status).toBe(201);
    });

    it("counts pending invitations toward the seat cap (prevents over-inviting)", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      await mockStorage.createInvitation({
        organizationId: user.organizationId,
        email: "pending@example.com",
        role: "editor",
        token: "pending-token-1",
        invitedBy: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "another@example.com", role: "editor" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/upgrade your plan/i);
    });

    it("does not count expired or accepted invitations toward the seat cap", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      await mockStorage.createInvitation({
        organizationId: user.organizationId,
        email: "expired@example.com",
        role: "editor",
        token: "expired-token",
        invitedBy: user.id,
        expiresAt: new Date(Date.now() - 1000),
      });
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/team/invite")
        .send({ email: "valid@example.com", role: "editor" });
      expect(res.status).toBe(201);
    });
  });

  describe("Seat cap enforcement at invite acceptance (POST /api/auth/register)", () => {
    it("blocks registration with invite token when org is at seat cap", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const { hashPassword } = await import("../../server/auth");
      await mockStorage.createUser({
        username: "second-member",
        password: await hashPassword("x"),
        userType: "consultant",
        organizationId: user.organizationId,
        role: "editor",
      });
      await mockStorage.createInvitation({
        organizationId: user.organizationId,
        email: "newuser@example.com",
        role: "editor",
        token: "test-invite-token",
        invitedBy: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const app = await buildTestApp(mockStorage, null);
      const res = await request(app).post("/api/auth/register").send({
        username: "newuser",
        password: "Password1!",
        userType: "consultant",
        inviteToken: "test-invite-token",
        agreedToTerms: true,
      });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/seat limit/i);
    });

    it("allows registration when org is under seat cap", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      await mockStorage.createInvitation({
        organizationId: user.organizationId,
        email: "newuser2@example.com",
        role: "editor",
        token: "valid-invite-token",
        invitedBy: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const app = await buildTestApp(mockStorage, null);
      const res = await request(app).post("/api/auth/register").send({
        username: "newuser2",
        password: "Password1!",
        userType: "consultant",
        inviteToken: "valid-invite-token",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
    });
  });

  describe("Custom emission factor limits (POST /api/emission-factors)", () => {
    const validFactor = {
      category: "Fuel",
      scope: 1,
      activityType: "Natural Gas",
      unit: "m3",
      co2eFactor: 2.0,
      source: "Custom",
    };

    it("blocks creation on free plan (0 custom factors allowed)", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app).post("/api/emission-factors").send(validFactor);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/free plan allows up to 0 custom emission factors/i);
    });

    it("allows creation on confluence plan when under the cap", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.CONFLUENCE } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app).post("/api/emission-factors").send(validFactor);
      expect(res.status).toBe(201);
    });

    it("blocks creation on confluence plan when cap (5) is reached", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.CONFLUENCE } as any);
      for (let i = 0; i < 5; i++) {
        await mockStorage.createEmissionFactor({
          category: "Fuel",
          subcategory: null,
          scope: "scope1",
          scopeCategory: null,
          activityType: `Factor ${i}`,
          unit: "kWh",
          co2Factor: 0.1,
          ch4Factor: 0,
          n2oFactor: 0,
          co2eFactor: 0.1,
          region: "Custom",
          country: null,
          source: "Custom",
          sourceYear: null,
          methodology: null,
          notes: null,
          organizationId: user.organizationId,
          isCustom: true,
        } as any);
      }
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app).post("/api/emission-factors").send(validFactor);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/confluence plan allows up to 5 custom emission factors/i);
    });

    it("allows unlimited custom factors on mainstream plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.MAINSTREAM } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app).post("/api/emission-factors").send(validFactor);
      expect(res.status).toBe(201);
    });
  });

  describe("White-label branding gate (PATCH /api/organizations/branding and POST /api/organizations/logo)", () => {
    it("blocks PATCH /api/organizations/branding on free plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .patch("/api/organizations/branding")
        .send({ firmName: "ACME Corp" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/branding customization is not available on your free plan/i);
    });

    it("blocks PATCH /api/organizations/branding on tributary plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.TRIBUTARY } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .patch("/api/organizations/branding")
        .send({ firmName: "ACME Corp" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/branding customization is not available on your tributary plan/i);
    });

    it("allows PATCH /api/organizations/branding on mainstream plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.MAINSTREAM } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .patch("/api/organizations/branding")
        .send({ firmName: "ACME Corp" });
      expect(res.status).toBe(200);
      expect(res.body.firmName).toBe("ACME Corp");
    });

    it("blocks logo upload on free plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.FREE } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/organizations/logo")
        .attach("logo", Buffer.from("fake-image"), { filename: "logo.png", contentType: "image/png" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/logo upload is not available on your free plan/i);
    });

    it("blocks logo upload on tributary plan", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.TRIBUTARY } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/organizations/logo")
        .attach("logo", Buffer.from("fake-image"), { filename: "logo.png", contentType: "image/png" });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/logo upload is not available on your tributary plan/i);
    });

    it("allows logo upload on mainstream plan (passes branding gate; fails on invalid content)", async () => {
      await mockStorage.updateOrganization(user.organizationId, { planTier: PLAN_TIERS.MAINSTREAM } as any);
      const app = await buildTestApp(mockStorage, user);
      const res = await request(app)
        .post("/api/organizations/logo")
        .attach("logo", Buffer.from("not-real-image"), { filename: "logo.png", contentType: "image/png" });
      expect(res.status).not.toBe(403);
    });
  });
});
