import { describe, it, expect } from "vitest";

const live = !!process.env.DATABASE_URL;

describe.skipIf(!live)("deleting projects and clients clears dependent rows (live database)", () => {
  it("removes Scope 2 instruments with the project, including via client delete", async () => {
    const { storage } = await import("../../server/storage");
    const { db } = await import("../../server/db");
    const { organizations } = await import("../../shared/schema");
    const [org] = await db.insert(organizations).values({ name: `cascade-${Date.now()}` } as any).returning();
    const client = await storage.createClient({ name: "Cascade client", organizationId: org.id } as any);
    const client2 = await storage.createClient({ name: "Other client", organizationId: org.id } as any);
    const p1 = await storage.createProject({ name: "P1", organizationId: org.id, clientId: client.id, reportingPeriodStart: new Date("2025-01-01"), reportingPeriodEnd: new Date("2025-12-31") } as any);
    const p2 = await storage.createProject({ name: "P2", organizationId: org.id, clientId: client2.id, reportingPeriodStart: new Date("2025-01-01"), reportingPeriodEnd: new Date("2025-12-31") } as any);
    for (const p of [p1, p2]) await storage.createScope2Instrument({ projectId: p.id, type: "rec", description: "REC", mwh: 10, emissionFactor: 0, quality: {} } as any);

    await storage.deleteProject(p2.id, org.id);
    expect(await storage.getProject(p2.id, org.id)).toBeUndefined();
    expect(await storage.getScope2Instruments(p2.id)).toHaveLength(0);

    await storage.deleteClient(client.id, org.id);
    expect(await storage.getProject(p1.id, org.id)).toBeUndefined();
    expect(await storage.getScope2Instruments(p1.id)).toHaveLength(0);
  });
});
