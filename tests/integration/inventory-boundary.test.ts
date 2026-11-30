import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createMockStorage } from "./mock-storage";
import { buildTestApp, type TestUser } from "./test-helpers";
import type { IStorage } from "../../server/storage";

let mockStorage: IStorage;
vi.mock("../../server/storage", () => ({ get storage() { return mockStorage; } }));
vi.mock("../../server/email", () => ({ sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));
vi.mock("../../server/pdf-analyzer", () => ({ analyzePDFBuffer: vi.fn(), analyzePDFText: vi.fn() }));
vi.mock("../../server/pdf-parse-compat", () => ({ parsePDF: vi.fn() }));

let user: TestUser;
let projectId: string;
const body = { target: "scope:3", status: "excluded", reason: "Supplier information unavailable this year" };

beforeEach(async () => {
  mockStorage = createMockStorage();
  const org = await mockStorage.createOrganization({ name: "Boundary test" });
  user = { id: "editor-id", username: "boundary-editor", password: "", organizationId: org.id,
    role: "editor", userType: "consultant", emailVerified: true };
  const client = await mockStorage.createClient({ name: "Client", organizationId: org.id });
  const project = await mockStorage.createProject({ name: "Inventory", organizationId: org.id, clientId: client.id,
    reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" });
  projectId = project.id;
});

describe("Project reporting-boundary API", () => {
  it("persists reasons and actor/time, with old and new audit snapshots and no emissions entries", async () => {
    const app = await buildTestApp(mockStorage, user);
    const save = await request(app).patch(`/api/projects/${projectId}/boundary`).send(body);
    expect(save.status).toBe(200);
    expect(save.body.inventoryBoundary["scope:3"]).toMatchObject({ status: "excluded", reason: body.reason, updatedBy: user.id });
    expect(Date.parse(save.body.inventoryBoundary["scope:3"].updatedAt)).not.toBeNaN();
    const next = await request(app).patch(`/api/projects/${projectId}/boundary`).send({ ...body, status: "applicable", reason: "Supplier data obtained" });
    expect(next.status).toBe(200);
    const reloaded = await request(app).get(`/api/projects/${projectId}`);
    expect(reloaded.body.inventoryBoundary["scope:3"].status).toBe("applicable");
    const logs = await mockStorage.getAuditLogsByProject(projectId, user.organizationId);
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({ action: "update_inventory_boundary", userId: user.id,
      previousValue: { target: "scope:3", decision: { status: "excluded" } },
      newValue: { target: "scope:3", decision: { status: "applicable", reason: "Supplier data obtained" } } });
    expect(await mockStorage.getEmissionEntriesByProject(projectId, user.organizationId)).toEqual([]);
  });
  it.each(["applicable", "not_relevant", "excluded", "awaiting_assessment"])("accepts %s on a category", async status => {
    const app = await buildTestApp(mockStorage, user);
    const res = await request(app).patch(`/api/projects/${projectId}/boundary`)
      .send({ ...body, target: "category:3:cat15_investments", status });
    expect(res.status).toBe(200);
    expect(res.body.inventoryBoundary["category:3:cat15_investments"].status).toBe(status);
  });
  it("denies viewers, anonymous callers and other organizations, without audit side effects", async () => {
    for (const [actor, expected] of [[null, 401], [{ ...user, role: "viewer" }, 403],
      [{ ...user, organizationId: "other-org" }, 404]] as [TestUser | null, number][]) {
      const app = await buildTestApp(mockStorage, actor);
      const res = await request(app).patch(`/api/projects/${projectId}/boundary`).send(body);
      expect(res.status).toBe(expected);
    }
    expect(await mockStorage.getAuditLogsByProject(projectId, user.organizationId)).toEqual([]);
  });
  it("rejects invalid input and generic boundary overwrite attempts", async () => {
    const app = await buildTestApp(mockStorage, user);
    for (const patch of [{ reason: "" }, { reason: "   " }, { target: "scope:4" },
      { status: "not_applicable" }, { updatedBy: "forged-user" }]) {
      expect((await request(app).patch(`/api/projects/${projectId}/boundary`).send({ ...body, ...patch })).status).toBe(400);
    }
    expect((await request(app).patch(`/api/projects/${projectId}`).send({ inventoryBoundary: {} })).status).toBe(400);
    expect((await mockStorage.getProject(projectId, user.organizationId))?.inventoryBoundary).toEqual({});
    expect(await mockStorage.getAuditLogsByProject(projectId, user.organizationId)).toEqual([]);
  });
  it("does not touch recorded entries, linked factors or totals when an area is excluded", async () => {
    const app = await buildTestApp(mockStorage, user);
    const entry = await mockStorage.createEmissionEntry({ projectId, scope: 3, scopeCategory: "cat6_business_travel",
      description: "Flights", activityData: 100, activityUnit: "km", totalCo2e: 50, emissionFactorId: "saved-factor" });
    await request(app).patch(`/api/projects/${projectId}/boundary`).send(body).expect(200);
    expect(await mockStorage.getEmissionEntry(entry.id, user.organizationId)).toEqual(entry);
    const report = await request(app).get(`/api/projects/${projectId}/report`);
    expect(report.status).toBe(200);
    expect(report.text).toContain("Supplier information unavailable this year");
    expect(report.text).toContain("not automatic compliance or assurance");
  });
});
