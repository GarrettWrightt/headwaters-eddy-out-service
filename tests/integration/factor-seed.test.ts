// Runs against the live PostgreSQL database in DATABASE_URL. Restores the real library afterwards.
import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "crypto";
import { eq, inArray, like } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { seedDatabase, loadFactorLibrary, type FactorLibraryFile } from "../../server/seed";
import { emissionFactors, emissionEntries, projects, clients, organizations, type InsertEmissionFactor } from "../../shared/schema";

const tag = `test-${randomUUID().slice(0, 8)}`;
const factor = (libraryId: string, value: number): InsertEmissionFactor => ({
  libraryId, category: "Purchased Electricity", scope: 2, scopeCategory: "purchased_electricity",
  activityType: `Grid electricity ${libraryId}`, unit: "kgCO2e/kWh", co2Factor: value, ch4Factor: 0, n2oFactor: 0,
  co2eFactor: value, region: "Test", country: "US", regionCode: "US", source: "Test source", sourceYear: "2026",
  gasCoverage: "co2e",
});
const lib = (version: string, rows: InsertEmissionFactor[]): FactorLibraryFile => ({
  libraryVersion: version, count: rows.length, factors: rows.map((r) => ({ ...r, libraryVersion: version })),
});

let orgId: string | undefined;
afterAll(async () => {
  if (orgId) {
    const projectIds = (await db.select({ id: projects.id }).from(projects).where(eq(projects.organizationId, orgId))).map((p) => p.id);
    if (projectIds.length) await db.delete(emissionEntries).where(inArray(emissionEntries.projectId, projectIds));
    await db.delete(projects).where(eq(projects.organizationId, orgId));
    await db.delete(clients).where(eq(clients.organizationId, orgId));
    await db.delete(organizations).where(eq(organizations.id, orgId));
  }
  await seedDatabase(loadFactorLibrary()); // back to the real library; removes the test rows
  await db.delete(emissionFactors).where(like(emissionFactors.libraryVersion, `${tag}%`));
  await pool.end();
});

describe("versioned factor library loading (live database)", () => {
  it("adds a new version, deletes unused old factors, keeps referenced ones inactive, and is idempotent", async () => {
    const v1 = lib(`${tag}-v1`, [factor(`${tag}.a`, 0.1), factor(`${tag}.b`, 0.2)]);
    await seedDatabase(v1);
    const [a] = await db.select().from(emissionFactors).where(eq(emissionFactors.libraryId, `${tag}.a`));
    expect(a.isActive).toBe(true);

    // A saved entry uses factor a.
    const [org] = await db.insert(organizations).values({ name: `Seed test ${tag}` }).returning();
    orgId = org.id;
    const [client] = await db.insert(clients).values({ name: "Seed client", organizationId: org.id }).returning();
    const [project] = await db.insert(projects).values({ name: "Seed project", clientId: client.id, organizationId: org.id, reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" }).returning();
    await db.insert(emissionEntries).values({ projectId: project.id, scope: 2, scopeCategory: "purchased_electricity", description: "Grid", activityData: 10, activityUnit: "kWh", emissionFactorId: a.id, totalCo2e: 1 });

    const v2 = lib(`${tag}-v2`, [factor(`${tag}.c`, 0.3)]);
    const result = await seedDatabase(v2);
    expect(result.inserted).toBe(1);

    const rows = await db.select().from(emissionFactors).where(like(emissionFactors.libraryId, `${tag}.%`));
    const byId = Object.fromEntries(rows.map((r) => [r.libraryId, r]));
    expect(byId[`${tag}.a`]?.isActive).toBe(false); // kept for the saved entry
    expect(byId[`${tag}.b`]).toBeUndefined();        // unused: deleted
    expect(byId[`${tag}.c`]?.isActive).toBe(true);

    expect(await seedDatabase(v2)).toEqual({ inserted: 0, retired: 0, deleted: 0 });
  });
});
