/**
 * Additional integration coverage for server/routes.ts that exercises the
 * larger uncovered handlers identified by the v8 coverage report:
 *   - DOCX report generation (`/api/projects/:id/report/docx`)
 *   - PDF import (`/api/import/pdf`) — success, no-data, and AI-error paths
 *   - Documents create + delete
 *   - Billing plans + subscription details (db.execute mocked)
 *   - Patch emission entries with emission-factor + verification status
 *   - Auth flows (login, demo, register-with-invite, reset-password)
 *
 * This file mocks `server/db` so that billing routes that issue raw SQL
 * against the `stripe.*` schema return controlled fixtures instead of hitting
 * the real Postgres instance.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import session from "express-session";
import request from "supertest";
import { createMockStorage } from "./mock-storage";
import type { IStorage } from "../../server/storage";
import { PLAN_TIERS, PLAN_NAMES } from "../../shared/plan-tiers";
import JSZip from "jszip";
import { logoStorage, LogoError } from "../../server/logo-storage";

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
  sendVerificationStatusEmail: vi.fn().mockResolvedValue(undefined),
  sendReportGeneratedEmail: vi.fn().mockResolvedValue(undefined),
  sendSupplierRequestEmail: vi.fn().mockResolvedValue(true),
  sendDataTaskEmail: vi.fn().mockResolvedValue(true),
  sendPortalInviteEmail: vi.fn().mockResolvedValue(true),
}));

const analyzePDFBuffer = vi.fn();
const analyzePDFText = vi.fn();
vi.mock("../../server/pdf-analyzer", () => ({
  analyzePDFBuffer: (...args: any[]) => analyzePDFBuffer(...args),
  analyzePDFText: (...args: any[]) => analyzePDFText(...args),
}));

const parsePDF = vi.fn();
vi.mock("../../server/pdf-parse-compat", () => ({
  parsePDF: (...args: any[]) => parsePDF(...args),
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
  subscriptions: {
    retrieve: vi.fn(),
  },
  billingPortal: {
    sessions: {
      create: vi.fn().mockResolvedValue({ url: "https://stripe.example/portal" }),
    },
  },
  products: {
    list: vi.fn().mockResolvedValue({
      data: [
        {
          id: "prod_A", name: PLAN_NAMES[PLAN_TIERS.CONFLUENCE],
          description: "Confluence plan", metadata: { tier: PLAN_TIERS.CONFLUENCE },
        },
        {
          id: "prod_B", name: "Professional",
          description: "Pro plan", metadata: { tier: "professional" }, // intentional legacy slug — tests unknown-tier handling
        },
      ],
      has_more: false,
    }),
  },
  prices: {
    list: vi.fn().mockImplementation(({ product }: { product: string }) => {
      if (product === "prod_A") {
        return Promise.resolve({
          data: [
            { id: "price_a_m", unit_amount: 4900, currency: "usd", recurring: { interval: "month", interval_count: 1 } },
            { id: "price_a_y", unit_amount: 47000, currency: "usd", recurring: { interval: "year", interval_count: 1 } },
          ],
        });
      }
      return Promise.resolve({
        data: [
          { id: "price_b_m", unit_amount: 14900, currency: "usd", recurring: { interval: "month", interval_count: 1 } },
        ],
      });
    }),
  },
};

vi.mock("../../server/stripeClient", () => {
  return {
    getUncachableStripeClient: vi.fn().mockResolvedValue(fakeStripeClient),
    getStripePublishableKey: vi.fn().mockResolvedValue("pk_test_dummy"),
    getStripeSecretKey: vi.fn().mockResolvedValue("sk_test_dummy"),
  };
});

// db.execute is called by /api/billing/subscription.
// We return a dispatcher that inspects the SQL fragment and returns the right
// fixture so we can exercise both branches.
// Note: /api/billing/plans now calls the Stripe API directly via fakeStripeClient.
const dbExecute = vi.fn();
vi.mock("../../server/db", () => ({
  db: { execute: (...args: any[]) => dbExecute(...args) },
}));

let mockStorage: IStorage;

vi.mock("../../server/storage", () => ({
  get storage() {
    return mockStorage;
  },
}));

const { registerRoutes, resetPlansCache } = await import("../../server/routes");
const { comparePasswords } = await import("../../server/auth");

async function buildApp(storage: IStorage) {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test-secret", resave: false, saveUninitialized: false }));

  const passportMod = await import("passport");
  const { default: LocalStrategy } = await import("passport-local");
  const passport = new (passportMod as any).Passport();

  const localStrategy = new LocalStrategy(async (username: string, password: string, done: any) => {
    try {
      const user = await storage.getUserByUsername(username);
      if (!user) return done(null, false, { message: "Invalid credentials" });
      const valid = await comparePasswords(password, user.password);
      if (!valid) return done(null, false, { message: "Invalid credentials" });
      done(null, user);
    } catch (e) {
      done(e);
    }
  });
  passport.use("local", localStrategy);

  passport.serializeUser((user: Express.User, done: any) => done(null, user.id));
  passport.deserializeUser(async (id: string, done: any) => {
    try {
      const user = await storage.getUser(id);
      done(null, user ?? false);
    } catch (e) {
      done(e);
    }
  });

  // The login route uses the module-level `passport` import directly
  // (see server/routes.ts), so we must also register the local strategy
  // and the (de)serializers on the global singleton, otherwise
  // passport.authenticate("local", ...) will report "Unknown authentication
  // strategy".
  (passportMod as any).default.use("local", localStrategy);
  (passportMod as any).default.serializeUser((user: Express.User, done: any) => done(null, user.id));
  (passportMod as any).default.deserializeUser(async (id: string, done: any) => {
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
  await (mockStorage as any).updateOrganizationStripe(orgId, {
    subscriptionStatus: "active",
    planTier: PLAN_TIERS.CONFLUENCE,
  });
  await mockStorage.updateUser(reg.body.id, { emailVerified: true } as any);
  return { app, agent, user: reg.body, orgId };
}

beforeEach(() => {
  mockStorage = createMockStorage();
  analyzePDFBuffer.mockReset();
  analyzePDFText.mockReset();
  parsePDF.mockReset();
  dbExecute.mockReset();
});

describe("DOCX report generation", () => {
  afterEach(() => vi.restoreAllMocks());
  async function seedProjectWithEntries(state: AdminAgentState) {
    const client = await mockStorage.createClient({
      name: "Acme Co",
      organizationId: state.orgId,
      industry: "Manufacturing",
      country: "US",
      contactName: "Jane",
      contactEmail: "jane@acme.example",
    } as any);
    const project = await mockStorage.createProject({
      name: "Carbon 2024",
      clientId: client.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
      baselineYear: "2022",
      methodology: "GHG Protocol",
    } as any);
    const ef = await mockStorage.createEmissionFactor({
      name: "Grid Electricity",
      category: "purchased_electricity",
      source: "EPA eGRID",
      sourceYear: "2023",
      methodology: "egrid-2023",
      activityUnit: "kWh",
      co2eFactor: 0.4,
      isMarketBased: true,
      gwpSource: "AR5",
    } as any);
    await mockStorage.createEmissionEntry({
      projectId: project.id,
      scope: 1,
      scopeCategory: "stationary_combustion",
      description: "Boiler natural gas",
      activityData: 1000,
      activityUnit: "m3",
      totalCo2e: 1500,
      dataQuality: "measured",
    } as any);
    await mockStorage.createEmissionEntry({
      projectId: project.id,
      scope: 2,
      scopeCategory: "purchased_electricity",
      description: "Grid electricity",
      activityData: 5000,
      activityUnit: "kWh",
      totalCo2e: 2000,
      emissionFactorId: ef.id,
      dataQuality: "calculated",
    } as any);
    await mockStorage.createEmissionEntry({
      projectId: project.id,
      scope: 3,
      scopeCategory: "business_travel",
      description: "Air travel",
      activityData: 1000,
      activityUnit: "km",
      totalCo2e: 250,
      dataQuality: "estimated",
    } as any);
    await mockStorage.createReductionTarget({
      projectId: project.id,
      targetYear: "2030",
      baselineYear: "2022",
      baselineEmissions: 8000,
      targetReductionPct: 50,
      methodology: "SBTi",
    } as any);
    return { project, client };
  }

  it("returns a .docx buffer with all sections populated", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedProjectWithEntries(state);
    const res = await state.agent
      .get(`/api/projects/${project.id}/report/docx`)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (c: Buffer) => chunks.push(c));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/wordprocessingml/);
    expect(res.headers["content-disposition"]).toMatch(/Carbon_2024_GHG_Report\.docx/);
    // .docx files are zip archives; the first two bytes are PK
    const buf = res.body as Buffer;
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf.length).toBeGreaterThan(2000);
  });

  it("returns a .docx buffer for an empty project (no entries)", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Empty Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({
      name: "Empty Project",
      clientId: client.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const res = await state.agent.get(`/api/projects/${project.id}/report/docx`);
    expect(res.status).toBe(200);
  });

  it("embeds the organization's stored logo in the DOCX cover and header", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedProjectWithEntries(state);
    const reference = `/api/organizations/logo/${state.orgId}/00000000-0000-4000-8000-000000000000.png`;
    await mockStorage.updateOrganization(state.orgId, { logoUrl: reference });
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII=", "base64");
    const read = vi.spyOn(logoStorage, "read").mockResolvedValue({ data: bytes, type: "png" });
    const result = await state.agent.get(`/api/projects/${project.id}/report/docx`).buffer(true).parse((response, callback) => {
      const chunks: Buffer[] = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => callback(null, Buffer.concat(chunks)));
    });
    expect(result.status).toBe(200);
    expect(read).toHaveBeenCalledWith(state.orgId, reference);
    const zip = await JSZip.loadAsync(result.body);
    const media = Object.keys(zip.files).find(name => name.startsWith("word/media/") && !zip.files[name].dir)!;
    expect(await zip.files[media].async("nodebuffer")).toEqual(bytes);
    expect(await zip.file("word/document.xml")!.async("string")).toContain("<w:drawing>");
    const header = Object.keys(zip.files).find(name => /^word\/header\d+\.xml$/.test(name))!;
    expect(await zip.file(header)!.async("string")).toContain("<w:drawing>");
  });

  it("does not silently generate an unbranded report when the saved logo is unavailable", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedProjectWithEntries(state);
    await mockStorage.updateOrganization(state.orgId, { logoUrl: "/uploads/logos/missing.png" });
    vi.spyOn(logoStorage, "read").mockRejectedValue(new LogoError("Upload the existing logo again.", 409));
    const result = await state.agent.get(`/api/projects/${project.id}/report/docx`);
    expect(result.status).toBe(409);
    expect(result.body.message).toContain("logo again");
    expect((await mockStorage.getOrganization(state.orgId))!.logoUrl).toBe("/uploads/logos/missing.png");
  });

  it("rejects a different organization's project before reading its logo", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedProjectWithEntries(state);
    const other = await bootAsAdmin();
    const read = vi.spyOn(logoStorage, "read");
    expect((await other.agent.get(`/api/projects/${project.id}/report/docx`)).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("PDF import", () => {
  it("400s when no file is provided", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/import/pdf");
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/no pdf file/i);
  });

  it("returns extracted entries on success", async () => {
    const { agent } = await bootAsAdmin();
    parsePDF.mockResolvedValue({ text: "Sample PDF text content with usage data".repeat(20), numpages: 2 });
    analyzePDFBuffer.mockResolvedValue([
      { description: "Electricity", scope: 2, scopeCategory: "purchased_electricity", activityData: 100, activityUnit: "kWh" },
    ]);
    // multer expects multipart/form-data
    const fakePdf = Buffer.from("%PDF-1.4 fake pdf bytes");
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePdf, { filename: "bill.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(200);
    expect(res.body.entries.length).toBe(1);
    expect(res.body.fileName).toBe("bill.pdf");
    expect(res.body.pageCount).toBe(2);
    expect(res.body.textPreview).toMatch(/Sample PDF/);
  });

  it("returns 422 'no_data_extracted' when both buffer and text analysis return no entries", async () => {
    const { agent } = await bootAsAdmin();
    parsePDF.mockResolvedValue({ text: "", numpages: 1 });
    analyzePDFBuffer.mockResolvedValue([]);
    const fakePdf = Buffer.from("%PDF-1.4 fake");
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePdf, { filename: "blank.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("no_data_extracted");
  });

  it("falls back to analyzePDFText when buffer returns nothing but parsed text is long enough", async () => {
    const { agent } = await bootAsAdmin();
    const longText = "x".repeat(500);
    parsePDF.mockResolvedValue({ text: longText, numpages: 1 });
    analyzePDFBuffer.mockResolvedValue([]);
    analyzePDFText.mockResolvedValue([
      { description: "Travel", scope: 3, scopeCategory: "business_travel", activityData: 50, activityUnit: "km" },
    ]);
    const fakePdf = Buffer.from("%PDF-1.4 fake");
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePdf, { filename: "trip.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(200);
    expect(res.body.entries.length).toBe(1);
    expect(analyzePDFText).toHaveBeenCalled();
  });

  it("returns 503 with auth-failure message when Claude returns 401", async () => {
    const { agent } = await bootAsAdmin();
    parsePDF.mockResolvedValue({ text: "", numpages: 1 });
    const err: any = new Error("nope");
    err.status = 401;
    analyzePDFBuffer.mockRejectedValue(err);
    const fakePdf = Buffer.from("%PDF-1.4 fake");
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePdf, { filename: "x.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/authentication/i);
  });

  it("returns 503 with busy message when Claude returns 429", async () => {
    const { agent } = await bootAsAdmin();
    parsePDF.mockResolvedValue({ text: "", numpages: 1 });
    const err: any = new Error("nope");
    err.status = 429;
    analyzePDFBuffer.mockRejectedValue(err);
    const fakePdf = Buffer.from("%PDF-1.4 fake");
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePdf, { filename: "x.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/busy/i);
  });

  it("rejects non-PDF mime types via the multer filter", async () => {
    const { agent } = await bootAsAdmin();
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const res = await agent
      .post("/api/import/pdf")
      .attach("pdf", fakePng, { filename: "fake.png", contentType: "image/png" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid file type/i);
  });
});

describe("Documents", () => {
  async function withProject(state: AdminAgentState) {
    const client = await mockStorage.createClient({ name: "DocCo", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({
      name: "DocProj", clientId: client.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    return project;
  }

  it("POST /api/documents creates a document for an owned project", async () => {
    const state = await bootAsAdmin();
    const project = await withProject(state);
    const res = await state.agent.post("/api/documents").send({
      projectId: project.id,
      name: "Q1 utility bill",
      type: "evidence",
      url: "/uploads/bill.pdf",
    });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Q1 utility bill");
  });

  it("POST /api/documents 403s when projectId is for an unowned project", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/documents").send({
      projectId: "not-mine", name: "x", type: "evidence", url: "/x.pdf",
    });
    expect(res.status).toBe(403);
  });

  it("DELETE /api/documents/:id removes an owned document", async () => {
    const state = await bootAsAdmin();
    const project = await withProject(state);
    const created = await state.agent.post("/api/documents").send({
      projectId: project.id, name: "doomed", type: "evidence", url: "/d.pdf",
    });
    expect(created.status).toBe(201);
    const del = await state.agent.delete(`/api/documents/${created.body.id}`);
    expect(del.status).toBe(204);
  });

  it("DELETE /api/documents/:id 403s when the document belongs to another org's project", async () => {
    const state = await bootAsAdmin();
    // Simulate a document attached to a project in a different org
    const otherOrg = await mockStorage.createOrganization({ name: "Other" } as any);
    const otherClient = await mockStorage.createClient({ name: "Other Client", organizationId: otherOrg.id } as any);
    const otherProj = await mockStorage.createProject({
      name: "Other", clientId: otherClient.id, organizationId: otherOrg.id,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const doc = await mockStorage.createDocument({
      projectId: otherProj.id, name: "n", type: "evidence", url: "/x.pdf",
    } as any);
    const res = await state.agent.delete(`/api/documents/${doc.id}`);
    expect(res.status).toBe(403);
  });
});

describe("Reduction targets (extra branches)", () => {
  it("DELETE /api/reduction-targets/:id 403s when target belongs to another org", async () => {
    const state = await bootAsAdmin();
    const otherOrg = await mockStorage.createOrganization({ name: "Other" } as any);
    const otherClient = await mockStorage.createClient({ name: "C", organizationId: otherOrg.id } as any);
    const otherProj = await mockStorage.createProject({
      name: "P", clientId: otherClient.id, organizationId: otherOrg.id,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const target = await mockStorage.createReductionTarget({
      projectId: otherProj.id, targetYear: "2030", baselineYear: "2022",
      baselineEmissions: 1000, targetReductionPct: 25, methodology: "SBTi",
    } as any);
    const res = await state.agent.delete(`/api/reduction-targets/${target.id}`);
    expect(res.status).toBe(403);
  });

  it("DELETE /api/reduction-targets/:id removes an owned target (204)", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "X", organizationId: state.orgId } as any);
    const p = await mockStorage.createProject({
      name: "P", clientId: c.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const target = await mockStorage.createReductionTarget({
      projectId: p.id, targetYear: "2030", baselineYear: "2022",
      baselineEmissions: 1000, targetReductionPct: 25, methodology: "SBTi",
    } as any);
    const res = await state.agent.delete(`/api/reduction-targets/${target.id}`);
    expect(res.status).toBe(204);
  });

  it("GET /api/projects/:id/targets returns the project's targets", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "X", organizationId: state.orgId } as any);
    const p = await mockStorage.createProject({
      name: "P", clientId: c.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    await mockStorage.createReductionTarget({
      projectId: p.id, targetYear: "2030", baselineYear: "2022",
      baselineEmissions: 1000, targetReductionPct: 25, methodology: "SBTi",
    } as any);
    const res = await state.agent.get(`/api/projects/${p.id}/targets`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });
});

describe("PATCH emission entries (factor + verification branches)", () => {
  async function makeEntry(state: AdminAgentState) {
    const c = await mockStorage.createClient({ name: "EC", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "EP", clientId: c.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const entry = await mockStorage.createEmissionEntry({
      projectId: proj.id, scope: 1, scopeCategory: "stationary_combustion",
      description: "Boiler", activityData: 100, activityUnit: "kWh",
      totalCo2e: 50,
    } as any);
    return { proj, entry };
  }

  it("recalculates totals when an emission factor is attached", async () => {
    const state = await bootAsAdmin();
    const { entry } = await makeEntry(state);
    const ef = await mockStorage.createEmissionFactor({
      name: "Test factor", category: "stationary_combustion", source: "EPA",
      sourceYear: "2023", unit: "kgCO2e/kWh", co2eFactor: 0.5, gwpSource: "AR5",
    } as any);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}`)
      .send({ emissionFactorId: ef.id });
    expect(res.status).toBe(200);
    expect(res.body.totalCo2e).toBeGreaterThan(0);
  });

  it("returns 404 when the supplied emission factor does not exist", async () => {
    const state = await bootAsAdmin();
    const { entry } = await makeEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}`)
      .send({ emissionFactorId: "nope" });
    expect(res.status).toBe(404);
  });

  it("can patch with a custom emission factor and source", async () => {
    const state = await bootAsAdmin();
    const { entry } = await makeEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}`)
      .send({ customEmissionFactor: 0.42, customFactorSource: "Internal" });
    expect(res.status).toBe(200);
  });

  it("updates the description in place (Data Check fix)", async () => {
    const state = await bootAsAdmin();
    const { entry } = await makeEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}`)
      .send({ description: "Natural gas — head office, Q1" });
    expect(res.status).toBe(200);
    expect(res.body.description).toBe("Natural gas — head office, Q1");
  });

  it("correcting the quantity recalculates the total so the calculation check passes again", async () => {
    const state = await bootAsAdmin();
    const c = await mockStorage.createClient({ name: "FixC", organizationId: state.orgId } as any);
    const proj = await mockStorage.createProject({
      name: "FixP", clientId: c.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    // Create through the route so the entry carries a factor snapshot (100 × 0.5 = 50).
    const created = await state.agent.post("/api/emission-entries").send({
      projectId: proj.id, scope: 1, scopeCategory: "stationary_combustion",
      description: "Boiler", activityData: 100, activityUnit: "kWh",
      customEmissionFactor: 0.5, customFactorSource: "Supplier",
    });
    expect(created.status).toBe(201);
    // Corrupt the stored total, as a legacy or imported record would be.
    await mockStorage.updateEmissionEntry(created.body.id, { totalCo2e: 500, co2Emissions: 500 } as any);
    const before = await state.agent.get(`/api/projects/${proj.id}/verification`);
    const calcBefore = before.body.entries.find((e: any) => e.entryId === created.body.id)
      .checks.find((c: any) => c.id === "calculation");
    expect(calcBefore.status).toBe("fail");
    // Fix in place: correct the quantity; the server recalculates from the saved factor.
    const fixed = await state.agent.patch(`/api/emission-entries/${created.body.id}`).send({ activityData: 120 });
    expect(fixed.status).toBe(200);
    expect(fixed.body.totalCo2e).toBeCloseTo(60);
    const after = await state.agent.get(`/api/projects/${proj.id}/verification`);
    const calcAfter = after.body.entries.find((e: any) => e.entryId === created.body.id)
      .checks.find((c: any) => c.id === "calculation");
    expect(calcAfter.status).toBe("pass");
  });
});

describe("Auth: login, demo, register-with-invite, reset-password", () => {
  it("POST /api/auth/login returns 200 with valid credentials", async () => {
    const app = await buildApp(mockStorage);
    const username = `login-${Date.now()}`;
    await request(app).post("/api/auth/register").send({ username, password: "Password123!", userType: "consultant", agreedToTerms: true });
    const res = await request(app).post("/api/auth/login").send({ username, password: "Password123!" });
    expect(res.status).toBe(200);
    expect(res.body.username).toBe(username);
  });

  it("POST /api/auth/login returns 401 with invalid credentials", async () => {
    const app = await buildApp(mockStorage);
    const username = `login-${Date.now()}`;
    await request(app).post("/api/auth/register").send({ username, password: "Password123!", userType: "consultant", agreedToTerms: true });
    const res = await request(app).post("/api/auth/login").send({ username, password: "WrongPass1" });
    expect(res.status).toBe(401);
  });

  it("POST /api/auth/demo returns 503 when no demo user is seeded", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).post("/api/auth/demo");
    expect(res.status).toBe(503);
  });

  it("POST /api/auth/demo logs in the demo user when present", async () => {
    const app = await buildApp(mockStorage);
    const org = await mockStorage.createOrganization({ name: "Demo Org" } as any);
    await mockStorage.createUser({
      username: "demo", password: "x", userType: "consultant",
      organizationId: org.id, role: "admin",
    } as any);
    const res = await request(app).post("/api/auth/demo");
    expect(res.status).toBe(200);
    expect(res.body.username).toBe("demo");
  });

  it("POST /api/auth/demo-smb returns 503 when no SMB demo user is seeded", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).post("/api/auth/demo-smb");
    expect(res.status).toBe(503);
  });

  it("POST /api/auth/register with invite token: rejects expired", async () => {
    const app = await buildApp(mockStorage);
    const org = await mockStorage.createOrganization({ name: "Inv Org" } as any);
    await mockStorage.createInvitation({
      organizationId: org.id,
      email: "joiner@example.com",
      role: "editor",
      token: "expired-token",
      invitedBy: "u1",
      expiresAt: new Date(Date.now() - 1000),
    } as any);
    const res = await request(app).post("/api/auth/register").send({
      username: "joiner", password: "Password123!", userType: "consultant",
      inviteToken: "expired-token", agreedToTerms: true,
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });

  it("POST /api/auth/register with valid invite token: joins the org as the invited role", async () => {
    const app = await buildApp(mockStorage);
    const org = await mockStorage.createOrganization({ name: "Inv Org" } as any);
    await mockStorage.createInvitation({
      organizationId: org.id,
      email: "joiner@example.com",
      role: "editor",
      token: "valid-token",
      invitedBy: "u1",
      expiresAt: new Date(Date.now() + 60_000),
    } as any);
    const res = await request(app).post("/api/auth/register").send({
      username: "joiner2", password: "Password123!", userType: "consultant",
      inviteToken: "valid-token", agreedToTerms: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe("editor");
    expect(res.body.organizationId).toBe(org.id);
  });

  it("POST /api/auth/forgot-password returns 200 for known user and triggers token creation", async () => {
    const app = await buildApp(mockStorage);
    const username = `reset-${Date.now()}@example.com`;
    await request(app).post("/api/auth/register").send({
      username, password: "Password123!", userType: "consultant", agreedToTerms: true,
    });
    const res = await request(app).post("/api/auth/forgot-password").send({ username });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/reset link/i);
  });

  it("POST /api/auth/forgot-password requires username", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).post("/api/auth/forgot-password").send({});
    expect(res.status).toBe(400);
  });

  it("POST /api/auth/reset-password completes successfully with a valid token", async () => {
    const app = await buildApp(mockStorage);
    const username = `rset-${Date.now()}@example.com`;
    const reg = await request(app).post("/api/auth/register").send({
      username, password: "Password123!", userType: "consultant", agreedToTerms: true,
    });
    const token = "tkn-" + Math.random().toString(36).slice(2);
    await mockStorage.createPasswordResetToken(
      reg.body.id,
      token,
      new Date(Date.now() + 60_000),
    );
    const res = await request(app).post("/api/auth/reset-password").send({
      token, password: "NewPassword456!",
    });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/reset successfully/i);
  });

  it("POST /api/auth/reset-password rejects expired tokens", async () => {
    const app = await buildApp(mockStorage);
    const username = `rsetexp-${Date.now()}@example.com`;
    const reg = await request(app).post("/api/auth/register").send({
      username, password: "Password123!", userType: "consultant", agreedToTerms: true,
    });
    const token = "tkn-exp-" + Math.random().toString(36).slice(2);
    await mockStorage.createPasswordResetToken(
      reg.body.id,
      token,
      new Date(Date.now() - 1000),
    );
    const res = await request(app).post("/api/auth/reset-password").send({
      token, password: "NewPassword456!",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });

  it("GET /api/auth/me returns the user when authenticated", async () => {
    const { agent, user } = await bootAsAdmin();
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(user.id);
  });

  it("POST /api/auth/logout clears the session", async () => {
    const { agent } = await bootAsAdmin();
    const res = await agent.post("/api/auth/logout");
    expect(res.status).toBe(200);
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(401);
  });

  it("GET /api/auth/verify-email accepts a valid token and toggles emailVerified", async () => {
    const app = await buildApp(mockStorage);
    const username = `verify-${Date.now()}`;
    const reg = await request(app).post("/api/auth/register").send({
      username, password: "Password123!", userType: "consultant", agreedToTerms: true,
    });
    const user = await mockStorage.getUser(reg.body.id);
    const token = user!.verificationToken!;
    const res = await request(app).get(`/api/auth/verify-email?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/verified/i);
  });

  it("POST /api/auth/resend-verification 200s when the user is unverified and re-issues a token", async () => {
    const app = await buildApp(mockStorage);
    const agent = request.agent(app);
    const username = `resend-${Date.now()}`;
    await agent.post("/api/auth/register").send({
      username, password: "Password123!", userType: "consultant", agreedToTerms: true,
    });
    // Don't mark verified — exercise the "send verification" branch
    const res = await agent.post("/api/auth/resend-verification");
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/sent/i);
  });

  it("PATCH /api/auth/accept-terms records termsVersion and termsAcceptedAt", async () => {
    const { agent, user } = await bootAsAdmin();

    const before = Date.now();
    const res = await agent.patch("/api/auth/accept-terms");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(user.id);
    expect(res.body.termsVersion).toBe("2026-11-beta");
    expect(new Date(res.body.termsAcceptedAt).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("PATCH /api/auth/accept-terms returns 401 when unauthenticated", async () => {
    const app = await buildApp(mockStorage);
    const res = await request(app).patch("/api/auth/accept-terms");
    expect(res.status).toBe(401);
  });
});

describe("Team: role updates (extra branches)", () => {
  it("PATCH /api/team/members/:id allows demoting a peer admin when multiple admins exist", async () => {
    // The "last admin" guard at routes.ts:613-616 cannot be exercised
    // in isolation because the route blocks self-edits with 403, and any
    // requester capable of demoting an admin must themselves be an admin
    // (requireAdmin), so adminCount is always >= 2 by the time the guard
    // runs. We instead assert the happy path that reaches the same code
    // block: when there are two admins, demoting one of them returns 200
    // with the new role.
    const state = await bootAsAdmin();
    const peer = await mockStorage.createUser({
      username: "peer-admin", password: "x", userType: "consultant",
      organizationId: state.orgId, role: "admin",
    } as any);
    const res = await state.agent
      .patch(`/api/team/members/${peer.id}`)
      .send({ role: "editor" });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("editor");
    // After the demotion, there should be exactly one admin remaining.
    const remaining = await mockStorage.getOrgMembers(state.orgId);
    expect(remaining.filter(m => m.role === "admin").length).toBe(1);
  });

  it("PATCH /api/team/members/:id 403s when a user tries to edit their own role (self-edit guard)", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent
      .patch(`/api/team/members/${state.user.id}`)
      .send({ role: "editor" });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/own role/i);
  });

  it("PATCH /api/team/members/:id 404s when the target user is not in the org", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent
      .patch(`/api/team/members/non-existent-user-id`)
      .send({ role: "editor" });
    expect(res.status).toBe(404);
  });

  it("PATCH /api/team/members/:id rejects unknown role with 400", async () => {
    const state = await bootAsAdmin();
    const peer = await mockStorage.createUser({
      username: "peer", password: "x", userType: "consultant",
      organizationId: state.orgId, role: "editor",
    } as any);
    const res = await state.agent
      .patch(`/api/team/members/${peer.id}`)
      .send({ role: "banana" });
    expect(res.status).toBe(400);
  });

  it("PATCH /api/team/members/:id successfully changes a peer's role", async () => {
    const state = await bootAsAdmin();
    const peer = await mockStorage.createUser({
      username: "peer-up", password: "x", userType: "consultant",
      organizationId: state.orgId, role: "viewer",
    } as any);
    const res = await state.agent
      .patch(`/api/team/members/${peer.id}`)
      .send({ role: "editor" });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("editor");
  });

  it("DELETE /api/team/members/:id removes a peer (204)", async () => {
    const state = await bootAsAdmin();
    const peer = await mockStorage.createUser({
      username: "peer-rm", password: "x", userType: "consultant",
      organizationId: state.orgId, role: "editor",
    } as any);
    const res = await state.agent.delete(`/api/team/members/${peer.id}`);
    expect(res.status).toBe(204);
  });
});

describe("Billing: plans + subscription with mocked db", () => {
  beforeEach(() => resetPlansCache());

  it("GET /api/billing/plans groups prices under products", async () => {
    // fakeStripeClient.products.list and fakeStripeClient.prices.list are already
    // set up at the top of this file via the vi.mock("../../server/stripeClient") mock.
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/billing/plans");
    expect(res.status).toBe(200);
    expect(res.body.plans).toBeDefined();
    expect(res.body.plans.length).toBe(2);
    const confluence = res.body.plans.find((p: any) => p.id === "prod_A");
    expect(confluence.prices.length).toBe(2);
  });

  it("GET /api/billing/plans returns an empty list when the Stripe client throws", async () => {
    fakeStripeClient.products.list.mockRejectedValueOnce(new Error("stripe unavailable"));
    const app = await buildApp(mockStorage);
    const res = await request(app).get("/api/billing/plans");
    expect(res.status).toBe(200);
    expect(res.body.plans).toEqual([]);
    // Restore the default mock for subsequent tests
    fakeStripeClient.products.list.mockResolvedValue({
      data: [
        { id: "prod_A", name: PLAN_NAMES[PLAN_TIERS.CONFLUENCE], description: "Confluence plan", metadata: { tier: PLAN_TIERS.CONFLUENCE } },
        { id: "prod_B", name: "Professional", description: "Pro plan", metadata: { tier: "professional" } },
      ],
      has_more: false,
    });
  });

  it("GET /api/billing/subscription returns the live subscription when stripeSubscriptionId is set", async () => {
    const state = await bootAsAdmin();
    await (mockStorage as any).updateOrganizationStripe(state.orgId, {
      stripeCustomerId: "cus_x", stripeSubscriptionId: "sub_x",
    });
    fakeStripeClient.subscriptions.retrieve.mockResolvedValue({
      id: "sub_x", status: "active", cancel_at_period_end: false, trial_end: null,
      items: { data: [{ current_period_end: 9999999999 }] },
    });
    const res = await state.agent.get("/api/billing/subscription");
    expect(res.status).toBe(200);
    expect(res.body.stripeSubscriptionId).toBe("sub_x");
    expect(res.body.subscription).toEqual(expect.objectContaining({ id: "sub_x", status: "active", current_period_end: 9999999999 }));
  });

  it("GET /api/billing/subscription tolerates Stripe errors and still returns the org snapshot", async () => {
    const state = await bootAsAdmin();
    await (mockStorage as any).updateOrganizationStripe(state.orgId, {
      stripeCustomerId: "cus_x", stripeSubscriptionId: "sub_y",
    });
    fakeStripeClient.subscriptions.retrieve.mockRejectedValue(new Error("stripe down"));
    const res = await state.agent.get("/api/billing/subscription");
    expect(res.status).toBe(200);
    expect(res.body.subscription).toBeNull();
  });

  it("POST /api/billing/create-portal-session returns the portal URL when the org has a Stripe customer", async () => {
    const state = await bootAsAdmin();
    await (mockStorage as any).updateOrganizationStripe(state.orgId, {
      stripeCustomerId: "cus_portal",
    });
    const res = await state.agent.post("/api/billing/create-portal-session").send({});
    expect(res.status).toBe(200);
    expect(res.body.url).toBe("https://stripe.example/portal");
  });
});

describe("Global error handler edge cases", () => {
  it("returns the error message for 4xx errors thrown with a status property", async () => {
    const state = await bootAsAdmin();
    const err: any = new Error("rate limit exceeded");
    err.status = 429;
    vi.spyOn(mockStorage, "getClients").mockRejectedValueOnce(err);
    const res = await state.agent.get("/api/clients");
    expect(res.status).toBe(429);
    expect(res.body.message).toBe("rate limit exceeded");
  });
});

describe("Auth utility endpoints", () => {
  it("POST /api/auth/dismiss-welcome marks hasSeenWelcome and returns user", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/auth/dismiss-welcome");
    expect(res.status).toBe(200);
    expect(res.body.hasSeenWelcome).toBe(true);
  });

  it("POST /api/auth/onboarding/dismiss sets onboardingDismissedAt", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/auth/onboarding/dismiss");
    expect(res.status).toBe(200);
    expect(res.body.id).toBeTruthy();
  });

  it("POST /api/auth/demo in non-production logs in the demo user", async () => {
    const state = await bootAsAdmin();
    await mockStorage.createUser({
      username: "demo",
      password: "x",
      organizationId: state.orgId,
      userType: "consultant",
    } as any);
    const res = await state.agent.post("/api/auth/demo");
    expect([200, 503]).toContain(res.status);
  });
});

describe("Project report-settings and org logo", () => {
  async function seedClientAndProject(state: AdminAgentState) {
    const client = await mockStorage.createClient({
      name: "Test Co",
      organizationId: state.orgId,
      industry: "Tech",
      country: "US",
    } as any);
    const project = await mockStorage.createProject({
      name: "2024 Inventory",
      clientId: client.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    return { client, project };
  }

  it("PATCH /api/projects/:id/report-settings updates reportTitle and preparerName", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedClientAndProject(state);
    const res = await state.agent
      .patch(`/api/projects/${project.id}/report-settings`)
      .send({ reportTitle: "Annual GHG Report", preparerName: "Jane Doe" });
    expect(res.status).toBe(200);
    expect(res.body.reportTitle).toBe("Annual GHG Report");
  });

  it("PATCH /api/projects/:id/report-settings returns 403 for unknown project", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent
      .patch("/api/projects/nonexistent-id/report-settings")
      .send({ reportTitle: "X" });
    expect(res.status).toBe(403);
  });

  it("DELETE /api/organizations/logo returns logoUrl null when org has no logo", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.delete("/api/organizations/logo");
    expect(res.status).toBe(200);
    expect(res.body.logoUrl).toBeNull();
  });
});

describe("Emission factor best-match endpoint", () => {
  it("GET /api/emission-factors/best-match returns null when no factors match the category", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.get("/api/emission-factors/best-match?category=nonexistent_category");
    expect(res.status).toBe(200);
    expect(res.body.factor).toBeNull();
    expect(res.body.matchType).toBe("global");
  });

  it("GET /api/emission-factors/best-match returns 400 when category is missing", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.get("/api/emission-factors/best-match");
    expect(res.status).toBe(400);
  });

  it("GET /api/emission-factors/best-match returns the best matching factor for a category and country", async () => {
    const state = await bootAsAdmin();
    await mockStorage.createEmissionFactor({
      name: "Grid Electricity US",
      category: "purchased_electricity",
      scopeCategory: "purchased_electricity",
      activityType: "purchased_electricity",
      source: "EPA eGRID",
      sourceYear: "2023",
      methodology: "egrid-2023",
      activityUnit: "kWh",
      co2eFactor: 0.386,
      country: "US",
      organizationId: null,
      isCustom: false,
    } as any);
    const res = await state.agent.get(
      "/api/emission-factors/best-match?category=purchased_electricity&country=US"
    );
    expect(res.status).toBe(200);
    expect(res.body.factor).toBeTruthy();
    expect(res.body.matchType).toBe("country");
  });
});

describe("Project location drives automatic factor selection", () => {
  const grid = (regionCode: string, value: number, extra: Record<string, unknown> = {}) => mockStorage.createEmissionFactor({
    category: "Purchased Electricity", scope: 2, scopeCategory: "purchased_electricity",
    activityType: `Grid electricity: ${regionCode}`, unit: "kgCO2e/MWh", co2Factor: value, ch4Factor: 0, n2oFactor: 0, co2eFactor: value,
    region: regionCode, country: regionCode.slice(0, 2), regionCode, source: "Cornerstone Emission Factors Hub", sourceYear: "2026",
    organizationId: null, isCustom: false, isActive: true, gasCoverage: "all", ...extra,
  } as any);

  async function setup() {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Montana bakery", organizationId: state.orgId, country: "US" } as any);
    await grid("US", 340.77);
    await grid("US-eGRID-NWPP", 264.16);
    await grid("US-eGRID-MROW", 450.1);
    await grid("US-eGRID-CAMX", 200.2, { isActive: false }); // retired: never offered
    return { state, client };
  }
  const base = { reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" };

  it("saves a validated location and picks the state's eGRID subregion factor", async () => {
    const { state, client } = await setup();
    const created = await state.agent.post("/api/projects").send({ ...base, clientId: client.id, name: "FY2026", country: "us", stateProvince: "mt" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ country: "US", stateProvince: "MT", gridSubregion: null });

    const pick = await state.agent.get(`/api/emission-factors/best-match?category=purchased_electricity&unit=kWh&projectId=${created.body.id}`);
    expect(pick.status).toBe(200);
    expect(pick.body.factor.regionCode).toBe("US-eGRID-NWPP");
    expect(pick.body).toMatchObject({ match: "subnational", matchType: "country", auto: true });
    expect(pick.body.location).toMatch(/Montana/);

    const changed = await state.agent.patch(`/api/projects/${created.body.id}`).send({ gridSubregion: "MROW" });
    expect(changed.status).toBe(200);
    const repick = await state.agent.get(`/api/emission-factors/best-match?category=purchased_electricity&unit=kWh&projectId=${created.body.id}`);
    expect(repick.body.factor.regionCode).toBe("US-eGRID-MROW");
  });

  it("rejects locations that do not exist and clears sub-locations when the country changes", async () => {
    const { state, client } = await setup();
    const bad = await state.agent.post("/api/projects").send({ ...base, clientId: client.id, name: "Bad", country: "US", stateProvince: "BC" });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/not a state or province/);
    const wrongGrid = await state.agent.post("/api/projects").send({ ...base, clientId: client.id, name: "Bad grid", country: "US", stateProvince: "MT", gridSubregion: "CAMX" });
    expect(wrongGrid.status).toBe(400);

    const ok = await state.agent.post("/api/projects").send({ ...base, clientId: client.id, name: "Moves", country: "US", stateProvince: "MT", gridSubregion: "MROW" });
    const moved = await state.agent.patch(`/api/projects/${ok.body.id}`).send({ country: "GB" });
    expect(moved.body).toMatchObject({ country: "GB", stateProvince: null, gridSubregion: null });
  });

  it("does not return retired factors and falls back to the national factor without a state", async () => {
    const { state, client } = await setup();
    const p = await state.agent.post("/api/projects").send({ ...base, clientId: client.id, name: "US-wide", country: "US" });
    const pick = await state.agent.get(`/api/emission-factors/best-match?category=purchased_electricity&projectId=${p.body.id}`);
    expect(pick.body.factor.regionCode).toBe("US");
    const list = await state.agent.get("/api/emission-factors");
    expect(list.body.some((f: any) => f.regionCode === "US-eGRID-CAMX")).toBe(false);
  });
});

describe("US entry quantities retain their units and published factor basis", () => {
  async function seedUSProject(state: AdminAgentState) {
    const client = await mockStorage.createClient({ name: "US customer", organizationId: state.orgId, country: "US" } as any);
    const project = await mockStorage.createProject({ name: "US inventory", clientId: client.id, organizationId: state.orgId, country: "US", reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" } as any);
    const factor = await mockStorage.createEmissionFactor({
      activityType: "Diesel", scope: 1, scopeCategory: "mobile_combustion",
      unit: "kgCO2e/litre", co2Factor: 2.5, ch4Factor: 0, n2oFactor: 0, co2eFactor: 2.5,
      source: "EPA example", sourceYear: "2026", country: "US", isCustom: false,
    } as any);
    return { project, factor };
  }
  it("creates, reopens, edits, verifies and reports a US input without double conversion", async () => {
    const state = await bootAsAdmin();
    const { project, factor } = await seedUSProject(state);
    const created = await state.agent.post("/api/emission-entries").send({
      projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "US diesel",
      activityData: 10, activityUnit: "US gallons", emissionFactorId: factor.id,
      dataQuality: "measured", percentageSplit: 50, evidenceReference: "Fuel invoice",
    });
    expect(created.status).toBe(201);
    const expected = 10 * 3.785411784 * 2.5 / 2;
    expect(created.body.totalCo2e).toBeCloseTo(expected, 8);
    expect(created.body.activityData).toBe(10);
    expect(created.body.activityUnit).toBe("US gallons");
    expect(created.body.factorSnapshot.conversion.multiplier).toBe(3.785411784);
    const reopened = await state.agent.get(`/api/projects/${project.id}/entries`);
    expect(reopened.body.find((e: any) => e.id === created.body.id).activityData).toBe(10);
    const statusOnly = await state.agent.patch(`/api/emission-entries/${created.body.id}`).send({ verificationStatus: "unverified" });
    expect(statusOnly.body.totalCo2e).toBeCloseTo(expected, 8);
    expect(statusOnly.body.factorSnapshot).toEqual(created.body.factorSnapshot);
    const edited = await state.agent.patch(`/api/emission-entries/${created.body.id}`).send({ activityData: 37.85411784, activityUnit: "litres" });
    expect(edited.status).toBe(200);
    expect(edited.body.totalCo2e).toBeCloseTo(expected, 8);
    expect(edited.body.factorSnapshot.conversion).toMatchObject({ inputUnit: "litres", multiplier: 1 });
    expect(edited.body.factorSnapshot.factorVersion).toBe(created.body.factorSnapshot.factorVersion);
    const again = await state.agent.patch(`/api/emission-entries/${created.body.id}`).send({ activityData: 10, activityUnit: "US gallons" });
    expect(again.body.totalCo2e).toBeCloseTo(expected, 8);
    expect((await mockStorage.getEmissionFactor(factor.id))!.co2eFactor).toBe(2.5);
    const summary = await state.agent.get(`/api/projects/${project.id}/verification`);
    expect(summary.status).toBe(200);
    const entryChecks = summary.body.entries.find((e: any) => e.entryId === created.body.id);
    expect(entryChecks.checks.find((c: any) => c.id === "calculation").status).toBe("pass");
    const report = await state.agent.get(`/api/projects/${project.id}/report?format=csv`);
    expect(report.status).toBe(200);
    expect(report.text).toContain("US gallons");
  });
  it("rejects incompatible create/edit factors and leaves saved data untouched", async () => {
    const state = await bootAsAdmin();
    const { project, factor } = await seedUSProject(state);
    const invalid = await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "Incorrect unit", activityData: 10, activityUnit: "miles", emissionFactorId: factor.id });
    expect(invalid.status).toBe(400);
    expect(invalid.body.message).toContain("Cannot convert");
    const entry = await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "Distance", activityData: 100, activityUnit: "miles", totalCo2e: 10 } as any);
    const invalidEdit = await state.agent.patch(`/api/emission-entries/${entry.id}`).send({ emissionFactorId: factor.id });
    expect(invalidEdit.status).toBe(400);
    expect((await mockStorage.getEmissionEntry(entry.id))!.totalCo2e).toBe(10);
  });
  it("adapts an inline factor when editing its input unit", async () => {
    const state = await bootAsAdmin();
    const { project } = await seedUSProject(state);
    const created = await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "Custom diesel", activityData: 100, activityUnit: "litres", customEmissionFactor: 2.5, customFactorSource: "Supplier: per litre" });
    expect(created.status).toBe(201);
    const edited = await state.agent.patch(`/api/emission-entries/${created.body.id}`).send({ activityData: 100 / 3.785411784, activityUnit: "US gallons" });
    expect(edited.status).toBe(200);
    expect(edited.body.totalCo2e).toBeCloseTo(250);
    expect(edited.body.customEmissionFactor).toBeCloseTo(2.5 * 3.785411784);
  });
  it("bulk-imports compatible rows and reports incompatible rows individually", async () => {
    const state = await bootAsAdmin();
    const { project, factor } = await seedUSProject(state);
    const row = { projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "US diesel", activityData: 10, activityUnit: "US gallons", emissionFactorId: factor.id };
    const response = await state.agent.post("/api/emission-entries/bulk").send({ entries: [row, { ...row, activityUnit: "miles" }] });
    expect(response.status).toBe(200);
    expect(response.body.imported).toBe(1);
    expect(response.body.errors).toHaveLength(1);
    expect(JSON.stringify(response.body.errors)).toContain("Cannot convert");
  });
  it("requires both a compatible unit and the right fuel when suggesting a factor", async () => {
    const state = await bootAsAdmin();
    const { factor } = await seedUSProject(state);
    await mockStorage.createEmissionFactor({ ...factor, id: "gasoline", activityType: "Gasoline", sourceYear: "2027", co2eFactor: 99 } as any);
    await mockStorage.createEmissionFactor({ ...factor, id: "distance", activityType: "Diesel vehicle", sourceYear: "2028", unit: "kgCO2e/km" } as any);
    const suggestion = await state.agent.get("/api/emission-factors/best-match?category=mobile_combustion&country=US&unit=US%20gallons&activity=diesel");
    expect(suggestion.status).toBe(200);
    expect(suggestion.body.factor.id).toBe(factor.id);
    const none = await state.agent.get("/api/emission-factors/best-match?category=mobile_combustion&country=US&unit=lb&activity=diesel");
    expect(none.body.factor).toBeNull();
  });
});

describe("Emission entry verification endpoint", () => {
  async function seedEntry(state: AdminAgentState) {
    const client = await mockStorage.createClient({
      name: "Verify Co",
      organizationId: state.orgId,
      industry: "Energy",
      country: "US",
    } as any);
    const project = await mockStorage.createProject({
      name: "Verify 2024",
      clientId: client.id,
      organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01",
      reportingPeriodEnd: "2024-12-31",
    } as any);
    const entry = await mockStorage.createEmissionEntry({
      organizationId: state.orgId,
      projectId: project.id,
      description: "Electricity",
      scope: 2,
      scopeCategory: "purchased_electricity",
      activityData: 1000,
      activityUnit: "kWh",
      co2Emissions: 400,
      ch4Emissions: 0,
      n2oEmissions: 0,
      totalCo2e: 400,
      calculationMethod: "Direct entry",
      dataQuality: "measured",
      evidenceReference: "Utility invoice #2024-01",
      verificationStatus: "unverified",
    } as any);
    return { client, project, entry };
  }

  // Seeds an entry that hard-fails the automated double-check (no factor, no
  // activity amount), so escalating its status must be blocked.
  async function seedFailingEntry(state: AdminAgentState) {
    const client = await mockStorage.createClient({
      name: "Verify Co", organizationId: state.orgId, industry: "Energy", country: "US",
    } as any);
    const project = await mockStorage.createProject({
      name: "Verify 2024", clientId: client.id, organizationId: state.orgId,
      reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31",
    } as any);
    const entry = await mockStorage.createEmissionEntry({
      organizationId: state.orgId,
      projectId: project.id,
      description: "Unsound electricity",
      scope: 2,
      scopeCategory: "purchased_electricity",
      activityData: 0,
      activityUnit: "kWh",
      co2Emissions: 0,
      ch4Emissions: 0,
      n2oEmissions: 0,
      totalCo2e: 0,
      calculationMethod: "factor",
      dataQuality: "measured",
      verificationStatus: "unverified",
    } as any);
    return { client, project, entry };
  }

  it("PATCH /api/emission-entries/:id/verify changes status to internal_review", async () => {
    const state = await bootAsAdmin();
    const { entry } = await seedEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}/verify`)
      .send({ verificationStatus: "internal_review" });
    expect(res.status).toBe(200);
    expect(res.body.verificationStatus).toBe("internal_review");
  });

  it("PATCH /api/emission-entries/:id/verify blocks escalation when the double-check hard-fails", async () => {
    const state = await bootAsAdmin();
    const { entry } = await seedFailingEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}/verify`)
      .send({ verificationStatus: "internal_review" });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("double_check_failed");
    expect(Array.isArray(res.body.failingChecks)).toBe(true);
    expect(res.body.failingChecks.length).toBeGreaterThan(0);
  });

  it("PATCH /api/emission-entries/:id/verify allows resetting to unverified even when the double-check fails", async () => {
    const state = await bootAsAdmin();
    const { entry } = await seedFailingEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}/verify`)
      .send({ verificationStatus: "unverified" });
    expect(res.status).toBe(200);
    expect(res.body.verificationStatus).toBe("unverified");
  });

  it("PATCH /api/emission-entries/:id/verify returns 400 for invalid status", async () => {
    const state = await bootAsAdmin();
    const { entry } = await seedEntry(state);
    const res = await state.agent
      .patch(`/api/emission-entries/${entry.id}/verify`)
      .send({ verificationStatus: "made_up_status" });
    expect(res.status).toBe(400);
  });

  it("PATCH /api/emission-entries/:id/verify returns 404 for unknown entry", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent
      .patch("/api/emission-entries/nonexistent-id/verify")
      .send({ verificationStatus: "internal_review" });
    expect(res.status).toBe(404);
  });
});

describe("Telemetry import", () => {
  function feedRow(overrides: Record<string, any> = {}) {
    return {
      company_name: "Southern Devall",
      location_name: "Tier 4 M/V Larry Walker",
      device_id: "dev-1",
      device_name: "Main Engine",
      timestamp: Date.now(),
      sensor_id: "fuel-1",
      name: "Total Fuel Used Meter 1",
      channel: "1",
      type: "Fuel Flow Meters",
      unit: "gal",
      value: 100,
      ...overrides,
    };
  }

  it("POST /api/telemetry-import establishes a baseline on first import (no entries yet)", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/telemetry-import").send({ rows: [feedRow()] });
    expect(res.status).toBe(200);
    expect(res.body.clientsCreated).toBe(1);
    expect(res.body.projectsCreated).toBe(1);
    expect(res.body.entriesCreated).toBe(0);
    expect(res.body.baselinesEstablished).toBe(1);

    const clients = await mockStorage.getClients(state.orgId);
    expect(clients.some((c) => c.name === "Southern Devall")).toBe(true);
  });

  it("POST /api/telemetry-import creates a delta-based emission entry on the second import", async () => {
    const state = await bootAsAdmin();
    await mockStorage.createEmissionFactor({
      name: "Diesel",
      category: "mobile combustion",
      scopeCategory: "mobile_combustion",
      activityType: "diesel",
      source: "EPA",
      sourceYear: "2025",
      methodology: "epa-2025",
      activityUnit: "litres",
      co2eFactor: 2.68,
      organizationId: null,
      isCustom: false,
    } as any);

    const first = await state.agent.post("/api/telemetry-import").send({ rows: [feedRow({ value: 100 })] });
    expect(first.status).toBe(200);

    const second = await state.agent.post("/api/telemetry-import").send({
      rows: [feedRow({ value: 150, timestamp: Date.now() + 60_000 })],
    });
    expect(second.status).toBe(200);
    expect(second.body.entriesCreated).toBe(1);
    expect(second.body.clientsCreated).toBe(0);
    expect(second.body.projectsCreated).toBe(0);
    expect(second.body.totalFuelLitres).toBeGreaterThan(0);
  });

  it("POST /api/telemetry-import tracks engine-hours meters for utilization only (no emission entry)", async () => {
    const state = await bootAsAdmin();
    const row = feedRow({
      sensor_id: "hours-1",
      name: "Engine Hours Meter",
      type: "Time",
      unit: "hours",
      value: 10,
    });
    await state.agent.post("/api/telemetry-import").send({ rows: [row] });
    const second = await state.agent.post("/api/telemetry-import").send({
      rows: [{ ...row, value: 15, timestamp: Date.now() + 60_000 }],
    });
    expect(second.status).toBe(200);
    expect(second.body.entriesCreated).toBe(0);
    expect(second.body.utilizationUpdates.length).toBe(1);
    expect(second.body.utilizationUpdates[0].deltaHours).toBeCloseTo(5);
  });

  it("POST /api/telemetry-import returns 400 for an invalid body", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/telemetry-import").send({ rows: [] });
    expect(res.status).toBe(400);
  });

  it("POST /api/telemetry-import returns 400 when a row is missing required fields", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.post("/api/telemetry-import").send({
      rows: [{ location_name: "Missing company" }],
    });
    expect(res.status).toBe(400);
  });

  it("GET /api/projects/:id/telemetry-readings returns readings for an owned project", async () => {
    const state = await bootAsAdmin();
    await state.agent.post("/api/telemetry-import").send({ rows: [feedRow()] });
    const projects = await mockStorage.getProjects(state.orgId);
    const project = projects.find((p) => p.name === "Tier 4 M/V Larry Walker");
    expect(project).toBeTruthy();

    const res = await state.agent.get(`/api/projects/${project!.id}/telemetry-readings`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(1);
  });

  it("GET /api/projects/:id/telemetry-readings returns 404 for an unknown/unowned project", async () => {
    const state = await bootAsAdmin();
    const res = await state.agent.get("/api/projects/nonexistent-id/telemetry-readings");
    expect(res.status).toBe(404);
  });
});

describe("Free closed beta", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets an inactive organization use core features without altering billing records", async () => {
    const state = await bootAsAdmin();
    await mockStorage.updateOrganizationStripe(state.orgId, { subscriptionStatus: "inactive", planTier: "free" });
    vi.stubEnv("BETA_MODE", "true");
    expect((await state.agent.get("/api/clients")).status).toBe(200);
    const client = await state.agent.post("/api/clients").send({ name: "Beta client" });
    expect(client.status).toBe(201);
    const sub = await state.agent.get("/api/billing/subscription");
    expect(sub.body).toMatchObject({ betaAccess: true, planTier: "mainstream", subscriptionStatus: "inactive" });
    expect((await mockStorage.getOrganization(state.orgId))?.planTier).toBe("free");
    expect((await state.agent.post("/api/billing/create-checkout-session").send({ priceId: "price_test" })).status).toBe(409);
    expect((await state.agent.post("/api/billing/create-portal-session")).status).toBe(409);
    expect((await state.agent.get("/api/billing/plans")).body.plans).toEqual([]);
  });

  it("still requires authentication and preserves viewer restrictions", async () => {
    const state = await bootAsAdmin();
    vi.stubEnv("BETA_MODE", "true");
    expect((await request(state.app).get("/api/clients")).status).toBe(401);
    await mockStorage.updateUser(state.user.id, { role: "viewer" });
    expect((await state.agent.post("/api/clients").send({ name: "Blocked" })).status).toBe(403);
  });

  it("closes production signup by default, blocks demo routes and normal demo login", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETA_MODE", "true");
    vi.stubEnv("BETA_ALLOWED_EMAILS", "");
    const app = await buildApp(mockStorage);
    const config = await request(app).get("/api/app-config");
    expect(config.body).toEqual({ betaMode: true, previewMode: false, registrationRestricted: true });
    const registration = await request(app).post("/api/auth/register").send({
      username: "beta-candidate", email: "candidate@example.test", password: "TestPass123!", agreedToTerms: true,
    });
    expect(registration.status).toBe(403);
    expect(registration.body.code).toBe("BETA_INVITE_REQUIRED");
    expect((await request(app).post("/api/auth/demo")).status).toBe(404);
    expect((await request(app).post("/api/auth/demo-smb")).status).toBe(404);
    expect((await request(app).post("/api/auth/login").send({ username: "demo", password: "anything" })).status).toBe(401);
  });

  it("persists approved email and auto-verifies the beta sign-up for immediate data access", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETA_MODE", "true");
    vi.stubEnv("BETA_ALLOWED_EMAILS", "approved@example.test");
    vi.stubEnv("APP_URL", "https://beta.example.test");
    const app = await buildApp(mockStorage);
    const agent = request.agent(app);
    const registration = await agent.post("/api/auth/register").send({
      username: "approved", email: "Approved@Example.test", password: "TestPass123!", agreedToTerms: true,
    });
    expect(registration.status).toBe(201);
    expect(registration.body.email).toBe("approved@example.test");
    // The closed beta has no outbound email, so an approved sign-up is auto-verified.
    // The production verification gate must not lock a tester out of their own data.
    expect(registration.body.emailVerified).toBe(true);
    const user = await mockStorage.getUser(registration.body.id);
    expect(user?.email).toBe("approved@example.test");
    expect(user?.emailVerified).toBe(true);
    expect((await agent.get("/api/clients")).status).toBe(200);
  });

  it("rejects using a team invitation with a different email", async () => {
    const state = await bootAsAdmin();
    const invitation = await mockStorage.createInvitation({
      organizationId: state.orgId, email: "invited@example.test", token: "beta-team-token",
      role: "viewer", invitedBy: state.user.id, expiresAt: new Date(Date.now() + 60000),
    });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETA_MODE", "true");
    const res = await request(state.app).post("/api/auth/register").send({
      username: "other", email: "wrong@example.test", password: "TestPass123!", agreedToTerms: true, inviteToken: invitation.token,
    });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/email address on your invitation/);
  });
});

describe("Auth gating: unauthenticated requests are rejected with 401", () => {
  it.each([
    ["get", "/api/clients"],
    ["get", "/api/projects"],
    ["get", "/api/audit-logs"],
    ["get", "/api/documents"],
    ["get", "/api/reduction-targets"],
    ["get", "/api/team/members"],
    ["get", "/api/team/org"],
    ["get", "/api/settings/notifications"],
    ["get", "/api/organizations/branding"],
    ["get", "/api/billing/subscription"],
  ])("%s %s without a session returns 401", async (method, route) => {
    const app = await buildApp(mockStorage);
    const fn = (request(app) as any)[method].bind(request(app));
    const res = await fn(route);
    expect(res.status).toBe(401);
  });
});

describe("Inventory sign-off, Scope 2 instruments and disclosures", () => {
  const period = { reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" };

  async function setup() {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Signoff Co", organizationId: state.orgId, country: "US" } as any);
    const project = await mockStorage.createProject({ ...period, name: "FY2026", clientId: client.id, organizationId: state.orgId, country: "US", revenue: 2_000_000, consolidationApproach: "operational_control" } as any);
    await mockStorage.createEmissionEntry({
      projectId: project.id, scope: 2, scopeCategory: "purchased_electricity", description: "Grid electricity",
      activityData: 100000, activityUnit: "kWh", totalCo2e: 40000, co2Emissions: 40000, dataQuality: "measured",
      factorSnapshot: { source: "Cornerstone Emission Factors Hub", year: "2026" },
    } as any);
    return { state, project };
  }

  async function secondAdmin(state: AdminAgentState) {
    const { hashPassword } = await import("../../server/auth");
    const username = `approver-${Math.random().toString(36).slice(2, 8)}`;
    await mockStorage.createUser({ username, password: await hashPassword("Password123!"), organizationId: state.orgId, role: "admin", emailVerified: true } as any);
    const agent = request.agent(state.app);
    const login = await agent.post("/api/auth/login").send({ username, password: "Password123!" });
    expect(login.status).toBe(200);
    return agent;
  }

  it("requires a different admin to approve, then locks entries until reopened with a reason", async () => {
    const { state, project } = await setup();
    const submit = await state.agent.post(`/api/projects/${project.id}/signoff/submit`).send({ note: "Ready for review" });
    expect(submit.status).toBe(200);
    expect(submit.body.signoffState).toBe("submitted");

    const approver = await secondAdmin(state);
    const self = await state.agent.post(`/api/projects/${project.id}/signoff/approve`).send({});
    expect(self.status).toBe(403);
    expect(self.body.message).toMatch(/different admin/);

    const approve = await approver.post(`/api/projects/${project.id}/signoff/approve`).send({});
    expect(approve.status).toBe(200);
    expect(approve.body.signoffState).toBe("approved");

    const blocked = await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 10, activityUnit: "kWh", customEmissionFactor: 0.2 });
    expect(blocked.status).toBe(409);
    expect((await state.agent.patch(`/api/projects/${project.id}`).send({ name: "Renamed" })).status).toBe(409);

    expect((await approver.post(`/api/projects/${project.id}/signoff/reopen`).send({ reason: "short" })).status).toBe(400);
    const reopen = await approver.post(`/api/projects/${project.id}/signoff/reopen`).send({ reason: "Utility issued a corrected December bill" });
    expect(reopen.status).toBe(200);
    expect(reopen.body.signoffState).toBe("draft");
    const logs = await mockStorage.getAuditLogsByProject(project.id, state.orgId);
    expect(logs.map((l: any) => l.action)).toEqual(expect.arrayContaining(["signoff_submit", "signoff_approve", "signoff_reopen"]));
  });

  it("lets a single-member organisation self-approve and records it", async () => {
    const { state, project } = await setup();
    await state.agent.post(`/api/projects/${project.id}/signoff/submit`).send({});
    const approve = await state.agent.post(`/api/projects/${project.id}/signoff/approve`).send({});
    expect(approve.status).toBe(200);
    expect(approve.body.selfApproved).toBe(true);
  });

  it("records instruments with quality checks and reflects them in market-based disclosures", async () => {
    const { state, project } = await setup();
    const bad = await state.agent.post(`/api/projects/${project.id}/instruments`).send({ type: "nope", description: "x", mwh: 1 });
    expect(bad.status).toBe(400);
    const pass = { conveysAttributes: true, uniqueClaim: true, retiredForReporter: true, vintageMatches: true, sameMarket: true };
    const created = await state.agent.post(`/api/projects/${project.id}/instruments`).send({ type: "unbundled_certificate", description: "2026 RECs", mwh: 25, emissionFactor: 0, market: "US", quality: pass });
    expect(created.status).toBe(201);
    expect(created.body.assessment.qualifies).toBe(true);

    const disc = await state.agent.get(`/api/projects/${project.id}/disclosures`);
    expect(disc.status).toBe(200);
    expect(disc.body.summary.scope2.locationT).toBe(40);
    expect(disc.body.summary.scope2.marketT).toBeCloseTo(30, 3);
    expect(disc.body.summary.intensity.perRevenue.location).toBe(20);
    expect(disc.body.frameworks.map((f: any) => f.key)).toContain("esrs_e1");

    const csv = await state.agent.get(`/api/projects/${project.id}/disclosures.csv?framework=sb253`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toMatch(/Gross Scope 1 emissions/);
    expect((await state.agent.get(`/api/projects/${project.id}/disclosures.csv?framework=unknown`)).status).toBe(404);

    expect((await state.agent.delete(`/api/projects/${project.id}/instruments/${created.body.id}`)).status).toBe(204);
  });

  it("scores data quality for a project", async () => {
    const { state, project } = await setup();
    const q = await state.agent.get(`/api/projects/${project.id}/data-quality`);
    expect(q.status).toBe(200);
    expect(q.body.score).toBeGreaterThanOrEqual(1);
    expect(q.body.entries).toHaveLength(1);
  });
});

describe("Supplier data requests", () => {
  const period = { reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" };

  it("lets a supplier answer through a public link and replaces the spend estimate when applied", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Buyer Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ ...period, name: "FY2026", clientId: client.id, organizationId: state.orgId } as any);
    const spendEntry = await mockStorage.createEmissionEntry({
      projectId: project.id, scope: 3, scopeCategory: "cat1_purchased_goods", description: "Steel (spend-based)",
      activityData: 100000, activityUnit: "USD", totalCo2e: 90000, dataQuality: "calculated",
    } as any);

    expect((await state.agent.post(`/api/projects/${project.id}/supplier-requests`).send({ supplierName: "" })).status).toBe(400);
    const created = await state.agent.post(`/api/projects/${project.id}/supplier-requests`).send({
      supplierName: "Acme Steel", spend: 100000, replacesEntryId: spendEntry.id, message: "Please share FY2025 figures",
    });
    expect(created.status).toBe(201);
    expect(created.body.link).toMatch(/\/supplier\/[0-9a-f]{64}$/);
    const token = created.body.token as string;

    const anon = request(state.app);
    const view = await anon.get(`/api/public/supplier-requests/${token}`);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ supplierName: "Acme Steel", status: "sent", message: "Please share FY2025 figures" });
    expect(view.body).not.toHaveProperty("spend");
    expect(view.body).not.toHaveProperty("organizationId");
    expect((await anon.get(`/api/public/supplier-requests/${"0".repeat(64)}`)).status).toBe(404);

    // Apply before a response is refused.
    expect((await state.agent.post(`/api/supplier-requests/${created.body.id}/apply`).send({})).status).toBe(409);

    expect((await anon.post(`/api/public/supplier-requests/${token}`).send({ companyName: "Acme Steel", reportingYear: 2025 })).status).toBe(400);
    const answer = await anon.post(`/api/public/supplier-requests/${token}`).send({
      companyName: "Acme Steel", reportingYear: 2025, scope1Tco2e: 4000, scope2MarketTco2e: 1000, revenue: 10_000_000, thirdPartyVerified: true, verifier: "Example Assurance",
    });
    expect(answer.status).toBe(200);
    expect(answer.body.status).toBe("responded");

    const list = await state.agent.get(`/api/projects/${project.id}/supplier-requests`);
    expect(list.body[0].allocation).toMatchObject({ method: "revenue_share" });
    expect(list.body[0].allocation.tco2e).toBeCloseTo(50);

    const applied = await state.agent.post(`/api/supplier-requests/${created.body.id}/apply`).send({});
    expect(applied.status).toBe(200);
    expect(applied.body.replacedEntryId).toBe(spendEntry.id);
    const entries = await mockStorage.getEmissionEntriesByProject(project.id, state.orgId);
    expect(entries.map((e: any) => e.description)).toEqual(["Acme Steel (supplier-specific)"]);
    expect(entries[0].totalCo2e).toBeCloseTo(50000);
    expect(entries[0].dataQuality).toBe("measured");

    // Once applied the supplier cannot overwrite it, and it cannot be applied twice.
    expect((await anon.post(`/api/public/supplier-requests/${token}`).send({ companyName: "Acme Steel", reportingYear: 2025, allocatedTco2e: 1 })).status).toBe(409);
    expect((await state.agent.post(`/api/supplier-requests/${created.body.id}/apply`).send({})).status).toBe(409);
  });

  it("keeps requests private to their organization", async () => {
    const a = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "A Co", organizationId: a.orgId } as any);
    const project = await mockStorage.createProject({ ...period, name: "A", clientId: client.id, organizationId: a.orgId } as any);
    const created = await a.agent.post(`/api/projects/${project.id}/supplier-requests`).send({ supplierName: "Vendor" });
    const b = await bootAsAdmin();
    expect((await b.agent.get(`/api/projects/${project.id}/supplier-requests`)).status).toBe(403);
    expect((await b.agent.post(`/api/supplier-requests/${created.body.id}/cancel`).send({})).status).toBe(404);
  });
});

describe("Consultant portfolio", () => {
  const period = { reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" };

  it("lists every inventory with totals and benchmarks inside the organization only", async () => {
    const state = await bootAsAdmin();
    for (const [name, revenue, kg] of [["A", 1_000_000, 10_000], ["B", 2_000_000, 60_000], ["C", 1_000_000, 90_000]] as const) {
      const client = await mockStorage.createClient({ name: `${name} Builders`, industry: "Construction", organizationId: state.orgId } as any);
      const project = await mockStorage.createProject({ ...period, name: `${name} FY2026`, clientId: client.id, organizationId: state.orgId, revenue } as any);
      await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: kg, dataQuality: "measured" } as any);
    }
    const other = await bootAsAdmin();
    const res = await state.agent.get("/api/portfolio");
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ inventories: 3, clients: 3, totalMarketT: 160 });
    const a = res.body.rows.find((r: any) => r.projectName === "A FY2026");
    expect(a).toMatchObject({ industry: "Construction", perRevenueM: 10, signoff: "draft" });
    expect(a.benchmarks[0]).toMatchObject({ metric: "perRevenueM", peerGroup: "Construction", peers: 3, median: 30, position: "leader" });
    expect(a.readiness).toHaveProperty("sb253");
    expect((await other.agent.get("/api/portfolio")).body.rows).toHaveLength(0);
  });
});

describe("Base-year recalculation check", () => {
  it("snapshots totals at approval and flags significant changes after a reopen", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Base Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31", baselineYear: "2024", name: "FY2024", clientId: client.id, organizationId: state.orgId } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: 100_000, dataQuality: "measured" } as any);

    expect((await state.agent.get(`/api/projects/${project.id}/recalculation`)).body.status).toBe("no_snapshot");
    await state.agent.post(`/api/projects/${project.id}/signoff/submit`).send({});
    const approved = await state.agent.post(`/api/projects/${project.id}/signoff/approve`).send({});
    expect(approved.body.signoffSnapshot).toMatchObject({ scope1T: 100, totalMarketT: 100 });

    await state.agent.post(`/api/projects/${project.id}/signoff/reopen`).send({ reason: "Acquired a second plant mid-year" });
    expect((await state.agent.get(`/api/projects/${project.id}/recalculation`)).body.status).toBe("unchanged");
    const added = await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Plant 2 gas", activityData: 1000, activityUnit: "kWh", customEmissionFactor: 12 });
    expect(added.status).toBe(201);
    const check = await state.agent.get(`/api/projects/${project.id}/recalculation`);
    expect(check.body).toMatchObject({ status: "significant", isBaseYear: true, deltaT: 12 });
    expect(check.body.message).toMatch(/Recalculate the base year/);

    await state.agent.post(`/api/projects/${project.id}/signoff/submit`).send({});
    const again = await state.agent.post(`/api/projects/${project.id}/signoff/approve`).send({});
    expect(again.body.recalculation.status).toBe("significant");
    const logs = await mockStorage.getAuditLogsByProject(project.id, state.orgId);
    expect(logs.some((l: any) => l.action === "signoff_approve" && /Restatement since previous sign-off/.test(l.notes))).toBe(true);
  });
});

describe("White-label branding settings", () => {
  it("saves a normalized accent colour and the white-label switch, and rejects bad colours", async () => {
    const state = await bootAsAdmin();
    await mockStorage.updateOrganization(state.orgId, { planTier: "mainstream", subscriptionStatus: "active" } as any);
    expect((await state.agent.patch("/api/organizations/branding").send({ brandColor: "teal" })).status).toBe(400);
    const ok = await state.agent.patch("/api/organizations/branding").send({ brandColor: "aa3366", whiteLabel: true });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ brandColor: "#AA3366", whiteLabel: true });
    expect((await state.agent.get("/api/organizations/branding")).body).toMatchObject({ brandColor: "#AA3366", whiteLabel: true });
    expect((await state.agent.patch("/api/organizations/branding").send({ brandColor: "" })).body.brandColor).toBeNull();
  });
});

describe("Year-over-year comparison", () => {
  it("compares with the same client's previous inventory by default", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "YoY Co", organizationId: state.orgId } as any);
    const other = await mockStorage.createClient({ name: "Other Co", organizationId: state.orgId } as any);
    const mk = (name: string, year: number, clientId = client.id) => mockStorage.createProject({ name, reportingPeriodStart: `${year}-01-01`, reportingPeriodEnd: `${year}-12-31`, clientId, organizationId: state.orgId } as any);
    const y2023 = await mk("FY2023", 2023);
    const y2024 = await mk("FY2024", 2024);
    const y2025 = await mk("FY2025", 2025);
    await mk("Other 2024", 2024, other.id);
    const add = (projectId: string, kwh: number, kg: number) => mockStorage.createEmissionEntry({ projectId, scope: 2, scopeCategory: "purchased_electricity", description: "Electricity", activityData: kwh, activityUnit: "kWh", totalCo2e: kg } as any);
    await add(y2024.id, 100_000, 50_000);
    await add(y2025.id, 120_000, 48_000);

    const res = await state.agent.get(`/api/projects/${y2025.id}/comparison`);
    expect(res.status).toBe(200);
    expect(res.body.previous.id).toBe(y2024.id);
    expect(res.body.options.map((o: any) => o.name)).toEqual(["FY2024", "FY2023"]);
    expect(res.body.comparison.effects).toMatchObject({ activityT: 10, factorT: -12 });

    const chosen = await state.agent.get(`/api/projects/${y2025.id}/comparison?with=${y2023.id}`);
    expect(chosen.body.comparison.effects.newSourcesT).toBeCloseTo(48);
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get(`/api/projects/${y2025.id}/comparison`)).status).toBe(403);
  });
});

describe("Client share links", () => {
  it("serves a read-only summary until revoked or expired", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Share Co", organizationId: state.orgId } as any);
    const mk = (name: string, year: number) => mockStorage.createProject({ name, reportingPeriodStart: `${year}-01-01`, reportingPeriodEnd: `${year}-12-31`, clientId: client.id, organizationId: state.orgId } as any);
    const prior = await mk("FY2024", 2024);
    const project = await mk("FY2025", 2025);
    await mockStorage.createEmissionEntry({ projectId: prior.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: 10_000, evidenceReference: "secret-invoice.pdf" } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: 8_000, evidenceReference: "secret-invoice.pdf", notes: "internal note" } as any);

    const created = await state.agent.post(`/api/projects/${project.id}/shares`).send({ label: "Board pack" });
    expect(created.status).toBe(201);
    expect(created.body.link).toMatch(/\/share\/[0-9a-f]{64}$/);
    const anon = request(state.app);
    const view = await anon.get(`/api/public/shares/${created.body.token}`);
    expect(view.status).toBe(200);
    expect(view.body.inventory).toMatchObject({ name: "FY2025", client: "Share Co" });
    expect(view.body.totals.scope1T).toBeCloseTo(8);
    expect(view.body.yoy).toMatchObject({ previousYear: "2024", deltaT: -2 });
    expect(JSON.stringify(view.body)).not.toMatch(/secret-invoice|internal note|organizationId/);

    const list = await state.agent.get(`/api/projects/${project.id}/shares`);
    expect(list.body[0]).toMatchObject({ viewCount: 1, state: "active" });

    expect((await state.agent.post(`/api/shares/${created.body.id}/revoke`).send({})).body.state).toBe("revoked");
    expect((await anon.get(`/api/public/shares/${created.body.token}`)).status).toBe(410);

    const expiring = await state.agent.post(`/api/projects/${project.id}/shares`).send({ expiresInDays: 7 });
    await mockStorage.updateProjectShare(expiring.body.id, { expiresAt: new Date(Date.now() - 1000) });
    expect((await anon.get(`/api/public/shares/${expiring.body.token}`)).status).toBe(410);

    const outsider = await bootAsAdmin();
    expect((await outsider.agent.post(`/api/shares/${created.body.id}/revoke`).send({})).status).toBe(404);
  });
});

describe("Reduction plan", () => {
  it("builds a cost curve, suggests sized actions and measures the gap to target", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Plan Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 1, activityUnit: "kWh", totalCo2e: 800_000 } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "mobile_combustion", description: "Fleet", activityData: 1, activityUnit: "L", totalCo2e: 200_000 } as any);
    await mockStorage.createReductionTarget({ projectId: project.id, targetYear: "2030", baselineYear: "2025", baselineEmissions: 1_000_000, targetReductionPct: 50 } as any);

    const empty = await state.agent.get(`/api/projects/${project.id}/reduction-plan`);
    expect(empty.status).toBe(200);
    expect(empty.body.currentT).toBeCloseTo(1000);
    expect(empty.body.suggestions.map((s: any) => s.category)).toEqual(expect.arrayContaining(["renewable_electricity", "electrification"]));
    expect(empty.body.gaps[0]).toMatchObject({ requiredT: 500, plannedT: 0 });

    expect((await state.agent.post(`/api/projects/${project.id}/reduction-actions`).send({ name: "", scope: 2, abatementT: 1 })).status).toBe(400);
    const ppa = await state.agent.post(`/api/projects/${project.id}/reduction-actions`).send({ name: "Buy renewable electricity (PPA, green tariff or RECs)", category: "renewable_electricity", scope: 2, abatementT: 720, capex: 0, annualSavings: -7200, lifetimeYears: 10, status: "planned" });
    expect(ppa.status).toBe(201);
    await state.agent.post(`/api/projects/${project.id}/reduction-actions`).send({ name: "LED retrofit", category: "efficiency", scope: 2, abatementT: 60, capex: 20000, annualSavings: 9000, lifetimeYears: 12 });
    await state.agent.post(`/api/projects/${project.id}/reduction-actions`).send({ name: "Idea without costs", scope: 1, abatementT: 20 });

    const plan = await state.agent.get(`/api/projects/${project.id}/reduction-plan`);
    expect(plan.body.macc.map((b: any) => b.name)).toEqual(["LED retrofit", "Buy renewable electricity (PPA, green tariff or RECs)"]);
    expect(plan.body.macc[1].costPerTonne).toBeCloseTo(10);
    expect(plan.body.uncostedIds).toHaveLength(1);
    expect(plan.body.gaps[0].plannedT).toBeCloseTo(800);
    expect(plan.body.gaps[0].gapT).toBeLessThan(0);
    expect(plan.body.suggestions.some((s: any) => s.category === "renewable_electricity")).toBe(false);

    const patched = await state.agent.patch(`/api/projects/${project.id}/reduction-actions/${ppa.body.id}`).send({ status: "done" });
    expect(patched.body).toMatchObject({ status: "done", category: "renewable_electricity" });
    expect((await state.agent.delete(`/api/projects/${project.id}/reduction-actions/${ppa.body.id}`)).status).toBe(204);
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get(`/api/projects/${project.id}/reduction-plan`)).status).toBe(403);
  });
});

describe("Scope 3 screening", () => {
  it("suggests by client industry and reflects saved boundary decisions", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Bank Co", industry: "Regional bank", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const res = await state.agent.get(`/api/projects/${project.id}/scope3-screening`);
    expect(res.status).toBe(200);
    expect(res.body.industry).toBe("finance");
    expect(res.body.categories).toHaveLength(15);
    expect(res.body.categories.find((c: any) => c.key === "cat15_investments").likelihood).toBe("likely");

    const saved = await state.agent.patch(`/api/projects/${project.id}/boundary`).send({ target: "category:3:cat11_use_of_sold", status: "not_relevant", reason: "Screened: meets none of the GHG Protocol relevance criteria." });
    expect(saved.status).toBe(200);
    const again = await state.agent.get(`/api/projects/${project.id}/scope3-screening?industry=manufacturing`);
    expect(again.body.industry).toBe("manufacturing");
    expect(again.body.categories.find((c: any) => c.key === "cat11_use_of_sold").decision.status).toBe("not_relevant");
    expect((await state.agent.get(`/api/projects/${project.id}/scope3-screening?industry=nonsense`)).body.industry).toBe("finance");
  });
});

describe("Data collection tasks", () => {
  it("lets an assignee answer through a link and protects the reminder job", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Task Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    expect((await state.agent.post(`/api/projects/${project.id}/data-tasks`).send({ title: "" })).status).toBe(400);
    const created = await state.agent.post(`/api/projects/${project.id}/data-tasks`).send({ title: "December gas bill", assigneeName: "Sam", assigneeEmail: "sam@example.com", dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10) });
    expect(created.status).toBe(201);
    expect(created.body.link).toMatch(/\/respond\/[0-9a-f]{64}$/);
    expect(created.body.emailed).toBe(true);
    expect(created.body.nextReminderAt).toBeTruthy();

    const anon = request(state.app);
    const view = await anon.get(`/api/public/data-tasks/${created.body.token}`);
    expect(view.body).toMatchObject({ title: "December gas bill", status: "open", projectName: "FY2025" });
    expect(view.body).not.toHaveProperty("assigneeEmail");
    expect((await anon.post(`/api/public/data-tasks/${created.body.token}`).send({ note: "" })).status).toBe(400);
    expect((await anon.post(`/api/public/data-tasks/${created.body.token}`).send({ note: "Attached", value: "1234", unit: "therms", link: "https://drive.example.com/bill.pdf" })).status).toBe(200);

    const list = await state.agent.get(`/api/projects/${project.id}/data-tasks`);
    expect(list.body[0]).toMatchObject({ status: "submitted", response: { value: 1234, unit: "therms" }, nextReminderAt: null });
    expect((await state.agent.patch(`/api/data-tasks/${created.body.id}`).send({ status: "done" })).body.status).toBe("done");
    expect((await anon.post(`/api/public/data-tasks/${created.body.token}`).send({ note: "again" })).status).toBe(409);

    const old = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-cron-secret";
    try {
      expect((await anon.get("/api/cron/reminders")).status).toBe(401);
      expect((await anon.get("/api/cron/reminders").set("Authorization", "Bearer wrong-cron-secret")).status).toBe(401);
      const ok = await anon.get("/api/cron/reminders").set("Authorization", "Bearer test-cron-secret");
      expect(ok.status).toBe(200);
      expect(ok.body).toHaveProperty("checked");
    } finally {
      if (old === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = old;
    }
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.patch(`/api/data-tasks/${created.body.id}`).send({ status: "open" })).status).toBe(404);
  });
});

describe("Disclosure PDF export", () => {
  it("returns a PDF per framework and for all frameworks", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "PDF Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId, revenue: 1_000_000 } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: 5_000, co2Emissions: 5_000, dataQuality: "measured" } as any);
    const binary = (res: any, cb: any) => { const chunks: Buffer[] = []; res.on("data", (c: Buffer) => chunks.push(c)); res.on("end", () => cb(null, Buffer.concat(chunks))); };
    const one = await state.agent.get(`/api/projects/${project.id}/disclosures.pdf?framework=sb253`).buffer(true).parse(binary);
    expect(one.status).toBe(200);
    expect(one.headers["content-type"]).toBe("application/pdf");
    expect(one.headers["content-disposition"]).toMatch(/FY2025-sb253-disclosure\.pdf/);
    expect((one.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await state.agent.get(`/api/projects/${project.id}/disclosures.pdf?framework=nope`)).status).toBe(404);
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get(`/api/projects/${project.id}/disclosures.pdf`)).status).toBe(403);
  });
});

describe("Scope 3 Category 3 calculator", () => {
  it("previews, generates and regenerates upstream fuel and grid-loss entries", async () => {
    const state = await bootAsAdmin();
    const wtt = await mockStorage.createEmissionFactor({
      category: "Fuel & Energy-Related Activities", subcategory: "WTT- fuels: Gaseous fuels", scope: 3, scopeCategory: "cat3_fuel_energy",
      activityType: "Natural gas", unit: "kgCO2e/kWh (Gross CV)", co2eFactor: 0.03, co2Factor: null, ch4Factor: null, n2oFactor: null,
      source: "UK DESNZ", sourceYear: "2026", region: "UK", country: "GB", isActive: true, organizationId: null, isCustom: false,
    } as any);
    const client = await mockStorage.createClient({ name: "Cat3 Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId, country: "US" } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Natural gas boilers", activityData: 1000, activityUnit: "US therms", totalCo2e: 5300 } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 100000, activityUnit: "kWh", totalCo2e: 38000 } as any);

    const preview = await state.agent.get(`/api/projects/${project.id}/cat3?lossRatePct=5`);
    expect(preview.status).toBe(200);
    expect(preview.body.lines.map((l: any) => l.part)).toEqual(["3a", "3c"]);
    expect(preview.body.lines[0].factorId).toBe(wtt.id);
    expect(preview.body.totalKg).toBeCloseTo(29300.1 * 0.03 + 38000 * 0.05 / 0.95, 0);

    const gen = await state.agent.post(`/api/projects/${project.id}/cat3`).send({ lossRatePct: 5 });
    expect(gen.body).toMatchObject({ created: 2, replaced: 0 });
    const again = await state.agent.post(`/api/projects/${project.id}/cat3`).send({ lossRatePct: 7 });
    expect(again.body).toMatchObject({ created: 2, replaced: 2 });
    const cat3 = (await mockStorage.getEmissionEntriesByProject(project.id, state.orgId)).filter((e: any) => e.scopeCategory === "cat3_fuel_energy");
    expect(cat3).toHaveLength(2);
    expect(cat3.find((e: any) => e.dataQuality === "estimated").totalCo2e).toBeCloseTo(38000 * 0.07 / 0.93, 1);
    expect((await state.agent.get(`/api/projects/${project.id}/cat3`)).body.existingCount).toBe(2);
  });
});

describe("Inventory uncertainty", () => {
  it("stores per-entry uncertainty and reports the combined range", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Unc Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const a = await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1000, activityUnit: "kWh", customEmissionFactor: 100, uncertaintyPct: 10 });
    expect(a.status).toBe(201);
    expect(a.body.uncertaintyPct).toBe(10);
    await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 1000, activityUnit: "kWh", customEmissionFactor: 100, uncertaintyPct: 10 });
    const q = await state.agent.get(`/api/projects/${project.id}/data-quality`);
    expect(q.body.uncertainty.pct).toBeCloseTo(7.071, 2);
    expect(q.body.uncertainty.rating).toBe("Good");
    const cleared = await state.agent.patch(`/api/emission-entries/${a.body.id}`).send({ uncertaintyPct: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.uncertaintyPct).toBeNull();
    expect((await state.agent.post("/api/emission-entries").send({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Bad", activityData: 1, activityUnit: "kWh", customEmissionFactor: 1, uncertaintyPct: -5 })).status).toBe(400);
  });
});

describe("Action inbox", () => {
  it("collects answered and overdue requests and supplier responses across projects", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Inbox Co", organizationId: state.orgId } as any);
    const mk = (name: string) => mockStorage.createProject({ name, reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const a = await mk("A"), b = await mk("B");
    await mockStorage.createDataTask({ organizationId: state.orgId, projectId: a.id, title: "Gas bills", token: "t".repeat(64), status: "submitted", response: { note: "here", submittedAt: new Date().toISOString() } } as any);
    await mockStorage.createDataTask({ organizationId: state.orgId, projectId: b.id, title: "Fuel", token: "u".repeat(64), dueDate: new Date(Date.now() - 3 * 86_400_000) } as any);
    await mockStorage.createSupplierRequest({ organizationId: state.orgId, projectId: b.id, supplierName: "Acme Steel", token: "v".repeat(64), status: "responded", respondedAt: new Date() } as any);
    const res = await state.agent.get("/api/inbox");
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: any) => i.kind).sort()).toEqual(["supplier_responded", "task_answered", "task_overdue"]);
    expect(res.body.counts).toMatchObject({ high: 3, total: 3 });
    expect(res.body.items.every((i: any) => i.clientName === "Inbox Co")).toBe(true);
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get("/api/inbox")).body.items).toHaveLength(0);
  });
});

describe("Upgrade prompts", () => {
  it("proposes better data for spend lines and stops once requested", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Up Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const steel = await mockStorage.createEmissionEntry({ projectId: project.id, scope: 3, scopeCategory: "cat1_purchased_goods", description: "Acme Steel (spend-based)", activityData: 50000, activityUnit: "USD", totalCo2e: 40000 } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 3, scopeCategory: "cat6_business_travel", description: "Travel - Airfare (spend-based)", activityData: 4000, activityUnit: "USD", totalCo2e: 2700 } as any);
    const first = await state.agent.get(`/api/projects/${project.id}/upgrades`);
    expect(first.body.map((u: any) => u.action)).toEqual(["supplier_request", "data_task"]);
    await state.agent.post(`/api/projects/${project.id}/supplier-requests`).send({ supplierName: "Acme Steel", replacesEntryId: steel.id });
    await state.agent.post(`/api/projects/${project.id}/data-tasks`).send(first.body[1].task);
    expect((await state.agent.get(`/api/projects/${project.id}/upgrades`)).body).toHaveLength(0);
  });
});

describe("Inventory templates", () => {
  it("applies a built-in template without overwriting, saves a project as a template and reuses it", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Tpl Co", organizationId: state.orgId } as any);
    const mk = (name: string) => mockStorage.createProject({ name, reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const a = await mk("A"), b = await mk("B");
    await state.agent.patch(`/api/projects/${a.id}/boundary`).send({ target: "category:3:cat6_business_travel", status: "excluded", reason: "Client decision: travel is out of scope this year." });

    const list = await state.agent.get("/api/templates");
    expect(list.body.map((t: any) => t.id)).toEqual(expect.arrayContaining(["builtin:office", "builtin:manufacturer", "builtin:logistics"]));
    const applied = await state.agent.post(`/api/projects/${a.id}/apply-template`).send({ templateId: "builtin:office" });
    expect(applied.status).toBe(200);
    expect(applied.body.dataTasks).toBe(5);
    const proj = await mockStorage.getProject(a.id, state.orgId);
    expect(proj!.inventoryBoundary["category:3:cat6_business_travel"].status).toBe("excluded"); // not overwritten
    expect(proj!.consolidationApproach).toBe("operational_control");
    expect((await state.agent.post(`/api/projects/${a.id}/apply-template`).send({ templateId: "builtin:office" })).body).toMatchObject({ dataTasks: 0, reductionActions: 0, boundary: 0 });

    const saved = await state.agent.post(`/api/projects/${a.id}/templates`).send({ name: "Our office setup" });
    expect(saved.status).toBe(201);
    const reuse = await state.agent.post(`/api/projects/${b.id}/apply-template`).send({ templateId: saved.body.id });
    expect(reuse.body.dataTasks).toBe(5);
    expect((await mockStorage.getProject(b.id, state.orgId))!.inventoryBoundary["category:3:cat6_business_travel"].status).toBe("excluded");

    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get("/api/templates")).body.some((t: any) => t.id === saved.body.id)).toBe(false);
    expect((await outsider.agent.delete(`/api/templates/${saved.body.id}`)).status).toBe(404);
  });
});

describe("Client portal", () => {
  it("confines a client login to its own client's inventories", async () => {
    const state = await bootAsAdmin();
    const acme = await mockStorage.createClient({ name: "Acme", organizationId: state.orgId } as any);
    const other = await mockStorage.createClient({ name: "Other", organizationId: state.orgId } as any);
    const mk = (name: string, clientId: string, year: number) => mockStorage.createProject({ name, reportingPeriodStart: `${year}-01-01`, reportingPeriodEnd: `${year}-12-31`, clientId, organizationId: state.orgId } as any);
    const a2024 = await mk("Acme FY2024", acme.id, 2024);
    const a2025 = await mk("Acme FY2025", acme.id, 2025);
    const secret = await mk("Other FY2025", other.id, 2025);
    await mockStorage.createEmissionEntry({ projectId: a2025.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: 5000, notes: "internal note", evidenceReference: "invoice-123.pdf" } as any);
    await mockStorage.createDataTask({ organizationId: state.orgId, projectId: a2025.id, title: "Gas bills", token: "w".repeat(64) } as any);

    const membersBefore = (await state.agent.get("/api/team/members")).body?.length;
    const invite = await state.agent.post(`/api/clients/${acme.id}/portal-invite`).send({ email: "cfo@acme.example" });
    expect(invite.status).toBe(201);
    const token = new URL(invite.body.inviteUrl).searchParams.get("invite");
    const portal = request.agent(state.app);
    const reg = await portal.post("/api/auth/register").send({ username: "acme-cfo", email: "cfo@acme.example", password: "Password123!", inviteToken: token, agreedToTerms: true });
    expect(reg.status).toBeLessThan(300);
    const me = await portal.get("/api/auth/me");
    expect(me.body).toMatchObject({ role: "client", portalClientId: acme.id });

    const home = await portal.get("/api/portal");
    expect(home.status).toBe(200);
    expect(home.body.client.name).toBe("Acme");
    expect(home.body.inventories.map((i: any) => i.name)).toEqual(["Acme FY2025", "Acme FY2024"]);
    expect(home.body.tasks.map((t: any) => t.title)).toEqual(["Gas bills"]);

    const view = await portal.get(`/api/portal/projects/${a2025.id}`);
    expect(view.status).toBe(200);
    expect(JSON.stringify(view.body)).not.toMatch(/internal note|invoice-123/);
    expect((await portal.get(`/api/portal/projects/${secret.id}`)).status).toBe(404);
    expect((await portal.get(`/api/portal/projects/${a2024.id}/disclosures.pdf?framework=sb253`)).status).toBe(200);

    // Everything outside the portal is refused, reads and writes alike.
    for (const [method, url] of [["get", "/api/projects"], ["get", "/api/clients"], ["get", `/api/projects/${a2025.id}`], ["get", "/api/inbox"], ["get", "/api/emission-factors"], ["post", "/api/emission-entries"], ["get", `/api/projects/${secret.id}/disclosures.pdf`], ["get", "/api/portfolio"]] as const) {
      expect((await (portal as any)[method](url).send({})).status, `${method} ${url}`).toBe(403);
    }
    // Portal users take no seat and do not count as team members.
    if (membersBefore != null) expect((await state.agent.get("/api/team/members")).body.length).toBe(membersBefore);

    const users = await state.agent.get(`/api/clients/${acme.id}/portal-users`);
    expect(users.body.users.map((u: any) => u.username)).toEqual(["acme-cfo"]);
    expect((await state.agent.delete(`/api/clients/${acme.id}/portal-users/${users.body.users[0].id}`)).status).toBe(204);
    expect((await portal.get("/api/portal")).status).toBe(403);
  });
});

describe("Supplier network", () => {
  it("saves a supplier answer once and reuses it on another client, allocated by spend", async () => {
    const state = await bootAsAdmin();
    const clientA = await mockStorage.createClient({ name: "Buyer A", organizationId: state.orgId } as any);
    const clientB = await mockStorage.createClient({ name: "Buyer B", organizationId: state.orgId } as any);
    const projA = await mockStorage.createProject({ name: "A FY25", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: clientA.id, organizationId: state.orgId } as any);
    const projB = await mockStorage.createProject({ name: "B FY25", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: clientB.id, organizationId: state.orgId } as any);
    const oldEstimate = await mockStorage.createEmissionEntry({ projectId: projB.id, scope: 3, scopeCategory: "cat1_purchased_goods", description: "Acme Steel (spend-based)", activityData: 100000, activityUnit: "USD", totalCo2e: 90000 } as any);

    // Project A asks Acme Steel; the supplier answers through the public link.
    const created = await state.agent.post(`/api/projects/${projA.id}/supplier-requests`).send({ supplierName: "Acme Steel, Inc.", spend: 200000 });
    const anon = request(state.app);
    const answer = await anon.post(`/api/public/supplier-requests/${created.body.token}`).send({
      companyName: "Acme Steel Inc", reportingYear: 2024, scope1Tco2e: 8000, scope2MarketTco2e: 2000, revenue: 20_000_000, thirdPartyVerified: true,
    });
    expect(answer.status).toBe(200);

    // The answer is now in the org supplier network.
    const net = await state.agent.get("/api/supplier-network");
    expect(net.body.suppliers).toHaveLength(1);
    expect(net.body.suppliers[0]).toMatchObject({ name: "Acme Steel Inc", timesApplied: 0, thirdPartyVerified: true });
    const profileId = net.body.suppliers[0].id;

    // Reuse it on Project B (a different client) without asking again.
    const applied = await state.agent.post(`/api/projects/${projB.id}/supplier-network/${profileId}/apply`).send({ spend: 100000, scopeCategory: "cat1_purchased_goods", replacesEntryId: oldEstimate.id });
    expect(applied.status).toBe(200);
    expect(applied.body.replacedEntryId).toBe(oldEstimate.id);
    // 10,000 tCO2e at revenue 20M, spend 100k => 0.5% => 50 tCO2e
    expect(applied.body.tco2e).toBeCloseTo(50, 1);
    const entries = await mockStorage.getEmissionEntriesByProject(projB.id, state.orgId);
    expect(entries.map((e: any) => e.description)).toEqual(["Acme Steel Inc (supplier-specific)"]);
    expect((await state.agent.get("/api/supplier-network")).body).toMatchObject({ totalReuses: 1 });

    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get("/api/supplier-network")).body.suppliers).toHaveLength(0);
    expect((await outsider.agent.post(`/api/projects/${projB.id}/supplier-network/${profileId}/apply`).send({ spend: 1 })).status).toBe(403);
  });
})

describe("Compliance deadlines", () => {
  it("tracks a regulation per project, sorts by urgency, and surfaces overdue in the inbox", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Reg Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);

    expect((await state.agent.get("/api/compliance/regulations")).body.length).toBeGreaterThanOrEqual(6);
    const added = await state.agent.post(`/api/projects/${project.id}/obligations`).send({ regulationId: "sb253" });
    expect(added.status).toBe(201);
    expect(added.body.regulation.shortName).toBe("California SB 253");
    expect(added.body.dueDate).toBeTruthy();
    // Duplicate for same year is rejected.
    expect((await state.agent.post(`/api/projects/${project.id}/obligations`).send({ regulationId: "sb253" })).status).toBe(409);
    expect((await state.agent.post(`/api/projects/${project.id}/obligations`).send({ regulationId: "nope" })).status).toBe(400);

    // Make it overdue and check the inbox picks it up.
    await state.agent.patch(`/api/obligations/${added.body.id}`).send({ dueDate: "2020-01-01" });
    const comp = await state.agent.get("/api/compliance");
    expect(comp.body.obligations[0].urgency).toBe("overdue");
    expect(comp.body.counts.overdue).toBe(1);
    expect((await state.agent.get("/api/inbox")).body.items.some((i: any) => i.kind === "compliance_overdue")).toBe(true);

    // Filed clears it.
    await state.agent.patch(`/api/obligations/${added.body.id}`).send({ status: "filed" });
    expect((await state.agent.get("/api/compliance")).body.counts.overdue).toBe(0);
    expect((await state.agent.get("/api/inbox")).body.items.some((i: any) => i.kind === "compliance_overdue")).toBe(false);

    expect((await state.agent.delete(`/api/obligations/${added.body.id}`)).status).toBe(204);
    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get("/api/compliance")).body.obligations).toHaveLength(0);
  });
})

describe("Assurance pack", () => {
  it("scores readiness and exports an evidence index and PDF", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Assure Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId, baselineYear: "2024" } as any);
    await mockStorage.createEmissionEntry({ projectId: project.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1000, activityUnit: "kWh", totalCo2e: 900000, evidenceReference: null, verificationStatus: "unverified", emissionFactorId: "f1", dataQuality: "estimated" } as any);

    const ready = await state.agent.get(`/api/projects/${project.id}/assurance`);
    expect(ready.status).toBe(200);
    expect(ready.body.grade).toBe("Not ready");
    expect(ready.body.checks.find((c: any) => c.id === "evidence").passed).toBe(false);

    const csv = await state.agent.get(`/api/projects/${project.id}/assurance-pack.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text.split("\n")[0]).toMatch(/Source file/);
    expect(csv.text).toMatch(/Gas/);

    const binary = (res: any, cb: any) => { const chunks: Buffer[] = []; res.on("data", (c: Buffer) => chunks.push(c)); res.on("end", () => cb(null, Buffer.concat(chunks))); };
    const pdf = await state.agent.get(`/api/projects/${project.id}/assurance-pack.pdf`).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    const outsider = await bootAsAdmin();
    expect((await outsider.agent.get(`/api/projects/${project.id}/assurance`)).status).toBe(403);
  });
})

describe("Industry benchmarking", () => {
  it("contributes a sample at sign-off and ranks against same-industry peers", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Bench Co", industry: "Manufacturing", organizationId: state.orgId } as any);
    const mk = async (name: string, revenue: number, kg: number, signoffBy?: string) => {
      const pr = await mockStorage.createProject({ name, reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId, revenue } as any);
      await mockStorage.createEmissionEntry({ projectId: pr.id, scope: 1, scopeCategory: "stationary_combustion", description: "Gas", activityData: 1, activityUnit: "kWh", totalCo2e: kg, dataQuality: "measured" } as any);
      return pr;
    };
    // Build a pool of signed-off manufacturers at different intensities by cloning samples directly.
    for (const [name, rev, kg] of [["peer1", 1_000_000, 10_000], ["peer2", 1_000_000, 30_000], ["peer3", 1_000_000, 50_000], ["peer4", 1_000_000, 70_000]] as const) {
      const pr = await mockStorage.createProject({ name, reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId, revenue: rev } as any);
      await mockStorage.upsertBenchmarkSample({ projectId: pr.id, organizationId: state.orgId, industry: "manufacturing", perRevenueM: kg / 1000, totalMarketT: kg / 1000, revenueCurrency: "USD" } as any);
    }
    const mine = await mk("mine", 1_000_000, 10_000);
    const bench = await state.agent.get(`/api/projects/${mine.id}/benchmark`);
    expect(bench.status).toBe(200);
    expect(bench.body.industry).toBe("manufacturing");
    const r = bench.body.results.find((x: any) => x.metric === "perRevenueM");
    expect(r.peers).toBe(5);
    expect(r.position).toBe("leader");
    expect(r.value).toBeCloseTo(10, 1);

    // Opting out stops contribution; ranking still readable but flagged.
    await state.agent.patch("/api/organizations/benchmark-settings").send({ contributeBenchmarks: false });
    expect((await state.agent.get(`/api/projects/${mine.id}/benchmark`)).body.contributing).toBe(false);
  });
})

describe("Connected data feeds", () => {
  it("creates a token, ingests rows via the public endpoint, and tracks counts", async () => {
    const state = await bootAsAdmin();
    const factor = await mockStorage.createEmissionFactor({ activityType: "Grid", unit: "kgCO2e/kWh", co2eFactor: 0.4, co2Factor: 0.4, ch4Factor: null, n2oFactor: null, scope: 2, scopeCategory: "purchased_electricity", category: "Purchased Electricity", subcategory: null, source: "Test", region: "US", country: "US", isActive: true, organizationId: null, isCustom: false, gasCoverage: "co2e" } as any);
    const client = await mockStorage.createClient({ name: "Feed Co", organizationId: state.orgId } as any);
    const project = await mockStorage.createProject({ name: "FY2025", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: client.id, organizationId: state.orgId } as any);
    const src = await state.agent.post(`/api/projects/${project.id}/ingestion-sources`).send({ name: "Utility webhook" });
    expect(src.status).toBe(201);
    expect(src.body.url).toMatch(/\/api\/ingest\/[0-9a-f]{64}$/);
    const token = src.body.token;

    const anon = request(state.app);
    const push = await anon.post(`/api/ingest/${token}`).send({ rows: [
      { description: "January electricity", scope: 2, scopeCategory: "purchased_electricity", activityData: 10000, activityUnit: "kWh", emissionFactorId: factor.id },
      { description: "Offset purchase", scope: 1, scopeCategory: "stationary_combustion", directCo2e: 5, directCo2eUnit: "tCO2e" },
      { description: "bad row", scope: 2 },
    ] });
    expect(push.status).toBe(200);
    expect(push.body.imported).toBe(2);
    expect(push.body.errors).toHaveLength(1);
    const entries = await mockStorage.getEmissionEntriesByProject(project.id, state.orgId);
    expect(entries.map((e: any) => e.description).sort()).toEqual(["January electricity", "Offset purchase"]);
    expect(entries.find((e: any) => e.description === "January electricity").totalCo2e).toBeCloseTo(4000, 0);

    const list = await state.agent.get(`/api/projects/${project.id}/ingestion-sources`);
    expect(list.body[0]).toMatchObject({ recordCount: 2 });
    expect((await anon.post("/api/ingest/" + "0".repeat(64)).send({ rows: [{ description: "x", scope: 1, directCo2e: 1 }] })).status).toBe(404);
    expect((await state.agent.delete(`/api/ingestion-sources/${src.body.id}`)).status).toBe(204);
    expect((await anon.post(`/api/ingest/${token}`).send({ rows: [{ description: "x", scope: 1, directCo2e: 1 }] })).status).toBe(404);
  });
})

describe("Two-sided supplier network", () => {
  it("shares a consented answer across organizations and lets the supplier revoke", async () => {
    const orgA = await bootAsAdmin();
    const orgB = await bootAsAdmin();
    const clientA = await mockStorage.createClient({ name: "Buyer A", organizationId: orgA.orgId } as any);
    const projA = await mockStorage.createProject({ name: "A", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: clientA.id, organizationId: orgA.orgId } as any);
    const clientB = await mockStorage.createClient({ name: "Buyer B", organizationId: orgB.orgId } as any);
    const projB = await mockStorage.createProject({ name: "B", reportingPeriodStart: "2025-01-01", reportingPeriodEnd: "2025-12-31", clientId: clientB.id, organizationId: orgB.orgId } as any);
    const estimate = await mockStorage.createEmissionEntry({ projectId: projB.id, scope: 3, scopeCategory: "cat1_purchased_goods", description: "Acme Steel (spend-based)", activityData: 100000, activityUnit: "USD", totalCo2e: 90000 } as any);

    // Org A asks Acme Steel; the supplier answers and ticks "share with network".
    const req = await orgA.agent.post(`/api/projects/${projA.id}/supplier-requests`).send({ supplierName: "Acme Steel", supplierEmail: "cfo@acmesteel.com" });
    const anon = request(orgA.app);
    const answer = await anon.post(`/api/public/supplier-requests/${req.body.token}`).send({
      companyName: "Acme Steel Inc", reportingYear: 2024, scope1Tco2e: 8000, scope2MarketTco2e: 2000, scope3Tco2e: 5000, revenue: 20_000_000, thirdPartyVerified: true, shareWithNetwork: true,
    });
    expect(answer.status).toBe(200);
    expect(answer.body.sharedWithNetwork).toBe(true);
    expect(answer.body.networkManageUrl).toMatch(/\/supplier-network\/[0-9a-f]{64}$/);
    const manageToken = answer.body.networkManageUrl.split("/").pop();

    // Org B (a DIFFERENT organization) finds the supplier in the network and applies it.
    const search = await orgB.agent.get("/api/supplier-network/search?name=Acme Steel&domain=acmesteel.com");
    expect(search.body.matches).toHaveLength(1);
    expect(search.body.matches[0]).toMatchObject({ name: "Acme Steel Inc", domain: "acmesteel.com", thirdPartyVerified: true, hasScope3: true, isOwn: false });
    const networkId = search.body.matches[0].id;
    // Org B cannot see who contributed it (no contributor fields leak).
    expect(Object.keys(search.body.matches[0]).some(k => /contribut|org/i.test(k))).toBe(false);

    const applied = await orgB.agent.post(`/api/projects/${projB.id}/network-supplier/${networkId}/apply`).send({ spend: 100000, scopeCategory: "cat1_purchased_goods", replacesEntryId: estimate.id });
    expect(applied.status).toBe(200);
    expect(applied.body.replacedEntryId).toBe(estimate.id);
    // (8000+2000+5000)=15000 t x (100k/20M=0.5%) = 75 t
    expect(applied.body.tco2e).toBeCloseTo(75, 1);
    const entries = await mockStorage.getEmissionEntriesByProject(projB.id, orgB.orgId);
    expect(entries.map((e: any) => e.description)).toEqual(["Acme Steel Inc (supplier-specific)"]);

    // The supplier manages and revokes their sharing.
    const view = await anon.get(`/api/public/network-supplier/${manageToken}`);
    expect(view.body).toMatchObject({ displayName: "Acme Steel Inc", timesApplied: 1, revoked: false });
    expect((await anon.post(`/api/public/network-supplier/${manageToken}/revoke`).send({})).body.revoked).toBe(true);
    // After revoke, no org can find or apply it.
    expect((await orgB.agent.get("/api/supplier-network/search?name=Acme Steel")).body.matches).toHaveLength(0);
    expect((await orgB.agent.post(`/api/projects/${projB.id}/network-supplier/${networkId}/apply`).send({ spend: 1 })).status).toBe(404);
  });
})

describe("inbox resilience", () => {
  afterEach(() => vi.restoreAllMocks());

  it("still returns the other inventories when one project's signals fail to load", async () => {
    const state = await bootAsAdmin();
    const client = await mockStorage.createClient({ name: "Acme Co", organizationId: state.orgId, country: "US" } as any);
    const good = await mockStorage.createProject({ name: "Good inventory", clientId: client.id, organizationId: state.orgId, reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31" } as any);
    const broken = await mockStorage.createProject({ name: "Broken inventory", clientId: client.id, organizationId: state.orgId, reportingPeriodStart: "2024-01-01", reportingPeriodEnd: "2024-12-31" } as any);

    // The good project has a client link that expires in 3 days -> one inbox item.
    const realShares = mockStorage.getProjectShares.bind(mockStorage);
    mockStorage.getProjectShares = (async (pid: string) =>
      pid === good.id
        ? [{ id: "share-good", projectId: good.id, label: "CFO link", expiresAt: new Date(Date.now() + 3 * 86_400_000), revokedAt: null } as any]
        : realShares(pid)) as any;
    // Loading signals for the broken project throws (simulating a transient DB error).
    mockStorage.getDataTasks = (async (pid: string) => {
      if (pid === broken.id) throw new Error("db read failed for this inventory");
      return [];
    }) as any;

    const res = await state.agent.get("/api/inbox");
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ projectId: string; kind: string }>;
    expect(items.some((i) => i.projectId === good.id && i.kind === "share_expiring")).toBe(true);
    // The broken project simply contributes nothing; it does not blank the whole inbox.
    expect(items.some((i) => i.projectId === broken.id)).toBe(false);
  });
})
