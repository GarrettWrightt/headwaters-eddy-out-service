import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";
import { auditLogs, clients, emissionEntries, organizations, projects } from "@shared/schema";
import type { BoundaryDecision } from "@shared/inventory-boundary";

const storage = new DatabaseStorage();
let orgId: string;
let clientId: string;
let projectId: string;
const decision = (status: BoundaryDecision["status"], reason: string): BoundaryDecision =>
  ({ status, reason, updatedAt: new Date().toISOString(), updatedBy: "boundary-storage-test" });

beforeAll(async () => {
  const org = await storage.createOrganization({ name: `Boundary test ${randomUUID()}` });
  orgId = org.id;
  const client = await storage.createClient({ organizationId: orgId, name: "Boundary test client" });
  clientId = client.id;
  const project = await storage.createProject({ organizationId: orgId, clientId, name: "Boundary persistence",
    reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" });
  projectId = project.id;
});
afterAll(async () => {
  // Only remove this run's own records; other validation runs share the database.
  if (projectId) {
    await db.delete(auditLogs).where(eq(auditLogs.projectId, projectId));
    await db.delete(emissionEntries).where(eq(emissionEntries.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  }
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (orgId) await db.delete(organizations).where(eq(organizations.id, orgId));
});

describe("Durable boundary decisions", () => {
  it("persists independent concurrent decisions and audit snapshots without changing entries", async () => {
    const entry = await storage.createEmissionEntry({ projectId, scope: 1, scopeCategory: "mobile_combustion",
      activityData: 12, activityUnit: "km", totalCo2e: 30, customEmissionFactor: 2.5, description: "Original record" });
    await Promise.all([
      storage.setBoundaryDecision(projectId, orgId, "scope:1", decision("excluded", "Awaiting fleet records")),
      storage.setBoundaryDecision(projectId, orgId, "category:3:cat15_investments", decision("not_relevant", "No investments")),
    ]);
    const reloaded = await new DatabaseStorage().getProject(projectId, orgId);
    expect(Object.keys(reloaded!.inventoryBoundary)).toHaveLength(2);
    expect(reloaded!.inventoryBoundary["scope:1"].reason).toBe("Awaiting fleet records");
    const logs = await storage.getAuditLogsByProject(projectId, orgId);
    expect(logs).toHaveLength(2);
    expect(logs.every(log => log.userId === "boundary-storage-test")).toBe(true);
    expect(await storage.getEmissionEntry(entry.id, orgId)).toEqual(entry);
    await storage.setBoundaryDecision(projectId, orgId, "scope:1", decision("applicable", "Fleet review finished"));
    const updatedLogs = await storage.getAuditLogsByProject(projectId, orgId);
    expect(updatedLogs.some(log => (log.previousValue as any)?.decision?.status === "excluded" &&
      (log.newValue as any)?.decision?.status === "applicable")).toBe(true);
  });
  it("does not allow a different organization to write or audit the project's boundary", async () => {
    const before = await storage.getAuditLogsByProject(projectId, orgId);
    expect(await storage.setBoundaryDecision(projectId, randomUUID(), "scope:2", decision("excluded", "Unauthorized"))).toBeUndefined();
    expect(await storage.getAuditLogsByProject(projectId, orgId)).toEqual(before);
  });
  it("rolls back the boundary decision if its audit insert fails", async () => {
    const before = await storage.getProject(projectId, orgId);
    // PostgreSQL text rejects NUL. This address is written only to the audit,
    // after the boundary update, so failure must roll the entire transaction back.
    await expect(storage.setBoundaryDecision(projectId, orgId, "scope:2",
      decision("excluded", "Must not persist without its audit"), "invalid\u0000address")).rejects.toThrow();
    expect((await storage.getProject(projectId, orgId))!.inventoryBoundary).toEqual(before!.inventoryBoundary);
  });
});
