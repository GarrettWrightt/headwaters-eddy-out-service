/**
 * Unit tests for server/storage.ts using a thin in-memory stub of drizzle's db.
 *
 * Drizzle's chained query builder is mocked with a recorder that lets each test
 * configure what `await` resolves to. This gives us coverage of the full
 * DatabaseStorage surface without depending on a live Postgres schema (which
 * is currently out of sync with the code we want to exercise).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { PLAN_TIERS } from "../../shared/plan-tiers";

type ChainSpec = "select" | "insert" | "update" | "delete";
interface ChainCall {
  kind: ChainSpec;
  table: unknown;
  values?: unknown;
  set?: unknown;
  selection?: unknown;
  where?: unknown;
  joinTable?: unknown;
  joinKind?: "inner" | "left";
  ordered?: boolean;
  returning?: boolean;
}

let lastCall: ChainCall | null = null;
const callLog: ChainCall[] = [];
let nextResult: unknown = [];

function makeChain(initial: ChainCall): any {
  const state = { ...initial };
  lastCall = state;
  callLog.push(state);

  function thenable(): PromiseLike<unknown> {
    return {
      then(onFulfilled, onRejected) {
        return Promise.resolve(nextResult).then(onFulfilled, onRejected);
      },
    } as PromiseLike<unknown>;
  }

  const builder: any = thenable();

  builder.from = (t: unknown) => {
    state.table = t;
    return builder;
  };
  builder.where = (w: unknown) => {
    state.where = w;
    return builder;
  };
  builder.values = (v: unknown) => {
    state.values = v;
    return builder;
  };
  builder.set = (v: unknown) => {
    state.set = v;
    return builder;
  };
  builder.returning = () => {
    state.returning = true;
    return builder;
  };
  builder.orderBy = () => {
    state.ordered = true;
    return builder;
  };
  builder.innerJoin = (t: unknown) => {
    state.joinTable = t;
    state.joinKind = "inner";
    return builder;
  };
  builder.leftJoin = (t: unknown) => {
    state.joinTable = t;
    state.joinKind = "left";
    return builder;
  };
  return builder;
}

const dbStub = {
  select: (sel?: unknown) => makeChain({ kind: "select", table: undefined, selection: sel }),
  insert: (t: unknown) => makeChain({ kind: "insert", table: t }),
  update: (t: unknown) => makeChain({ kind: "update", table: t }),
  delete: (t: unknown) => makeChain({ kind: "delete", table: t }),
};

vi.mock("../../server/db", () => ({ db: dbStub }));

beforeEach(() => {
  lastCall = null;
  callLog.length = 0;
  nextResult = [];
});

import {
  organizations, users, clients, projects, emissionFactors, emissionEntries,
  auditLogs, documents, reductionTargets, invitations, passwordResetTokens,
} from "@shared/schema";

async function loadStorage() {
  const { DatabaseStorage } = await import("../../server/storage");
  return new DatabaseStorage();
}

describe("DatabaseStorage organization methods", () => {
  it("getOrganization selects from organizations and returns first row", async () => {
    nextResult = [{ id: "o1", firmName: "A" }];
    const s = await loadStorage();
    const out = await s.getOrganization("o1");
    expect(out).toEqual({ id: "o1", firmName: "A" });
    expect(lastCall?.kind).toBe("select");
    expect(lastCall?.table).toBe(organizations);
  });

  it("createOrganization inserts and returns the created row", async () => {
    nextResult = [{ id: "o2", firmName: "B" }];
    const s = await loadStorage();
    const out = await s.createOrganization({ firmName: "B" } as any);
    expect(out).toEqual({ id: "o2", firmName: "B" });
    expect(lastCall?.kind).toBe("insert");
    expect(lastCall?.table).toBe(organizations);
    expect(lastCall?.values).toEqual({ firmName: "B" });
  });

  it("updateOrganizationStripe issues an update with returning()", async () => {
    nextResult = [{ id: "o3", planTier: PLAN_TIERS.CONFLUENCE }];
    const s = await loadStorage();
    const out = await s.updateOrganizationStripe("o3", { planTier: PLAN_TIERS.CONFLUENCE });
    expect(out.planTier).toBe(PLAN_TIERS.CONFLUENCE);
    expect(lastCall?.kind).toBe("update");
    expect(lastCall?.set).toEqual({ planTier: PLAN_TIERS.CONFLUENCE });
    expect(lastCall?.returning).toBe(true);
  });

  it("updateOrganization issues an update with returning()", async () => {
    nextResult = [{ id: "o3", firmName: "X" }];
    const s = await loadStorage();
    const out = await s.updateOrganization("o3", { firmName: "X" });
    expect(out.firmName).toBe("X");
  });

  it("getOrganizationByStripeCustomerId selects from organizations", async () => {
    nextResult = [{ id: "o9" }];
    const s = await loadStorage();
    const out = await s.getOrganizationByStripeCustomerId("cus_x");
    expect(out?.id).toBe("o9");
    expect(lastCall?.table).toBe(organizations);
  });
});

describe("DatabaseStorage user methods", () => {
  it("getUser selects from users", async () => {
    nextResult = [{ id: "u1" }];
    const s = await loadStorage();
    const out = await s.getUser("u1");
    expect(out?.id).toBe("u1");
    expect(lastCall?.table).toBe(users);
  });

  it("getUserByUsername selects from users", async () => {
    nextResult = [{ id: "u1", username: "alice" }];
    const s = await loadStorage();
    const out = await s.getUserByUsername("alice");
    expect(out?.username).toBe("alice");
  });

  it("getUserByVerificationToken selects from users", async () => {
    nextResult = [{ id: "u1", verificationToken: "vtok" }];
    const s = await loadStorage();
    const out = await s.getUserByVerificationToken("vtok");
    expect(out?.id).toBe("u1");
  });

  it("createUser inserts and returns the row", async () => {
    nextResult = [{ id: "u2", username: "u" }];
    const s = await loadStorage();
    const out = await s.createUser({ username: "u", password: "p" } as any);
    expect(out.id).toBe("u2");
    expect(lastCall?.kind).toBe("insert");
    expect(lastCall?.table).toBe(users);
  });

  it("updateUser updates and returns the row", async () => {
    nextResult = [{ id: "u3", role: "editor" }];
    const s = await loadStorage();
    const out = await s.updateUser("u3", { role: "editor" } as any);
    expect(out.role).toBe("editor");
    expect(lastCall?.set).toEqual({ role: "editor" });
  });

  it("updateUserPassword runs an update without returning()", async () => {
    nextResult = [];
    const s = await loadStorage();
    await s.updateUserPassword("u1", "h");
    expect(lastCall?.kind).toBe("update");
    expect(lastCall?.set).toEqual({ password: "h" });
    expect(lastCall?.returning).toBeUndefined();
  });

  it("getOrgMembers selects from users", async () => {
    nextResult = [{ id: "u1" }, { id: "u2" }];
    const s = await loadStorage();
    const out = await s.getOrgMembers("org-1");
    expect(out).toHaveLength(2);
    expect(lastCall?.table).toBe(users);
  });

  it("removeOrgMember updates org_id to NULL", async () => {
    const s = await loadStorage();
    await s.removeOrgMember("u1", "org-1");
    expect(lastCall?.kind).toBe("update");
    expect(lastCall?.table).toBe(users);
  });

  it("updateOrgMemberRole updates role and returns user", async () => {
    nextResult = [{ id: "u1", role: "viewer" }];
    const s = await loadStorage();
    const out = await s.updateOrgMemberRole("org-1", "u1", "viewer");
    expect(out.role).toBe("viewer");
    expect(lastCall?.set).toEqual({ role: "viewer" });
  });
});

describe("DatabaseStorage password reset tokens", () => {
  it("createPasswordResetToken inserts and returns the row", async () => {
    nextResult = [{ id: "t1", token: "tok" }];
    const s = await loadStorage();
    const expires = new Date();
    const out = await s.createPasswordResetToken("u1", "tok", expires);
    expect(out.token).toBe("tok");
    expect(lastCall?.kind).toBe("insert");
    expect(lastCall?.table).toBe(passwordResetTokens);
  });

  it("getPasswordResetToken selects by token", async () => {
    nextResult = [{ id: "t1", token: "tok" }];
    const s = await loadStorage();
    const out = await s.getPasswordResetToken("tok");
    expect(out?.token).toBe("tok");
  });

  it("deletePasswordResetToken deletes by token", async () => {
    const s = await loadStorage();
    await s.deletePasswordResetToken("tok");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(passwordResetTokens);
  });

  it("deletePasswordResetTokensByUser deletes by user", async () => {
    const s = await loadStorage();
    await s.deletePasswordResetTokensByUser("u1");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(passwordResetTokens);
  });
});

describe("DatabaseStorage invitations", () => {
  it("createInvitation inserts and returns the row", async () => {
    nextResult = [{ id: "inv1" }];
    const s = await loadStorage();
    const out = await s.createInvitation({
      organizationId: "o1",
      email: "x@y.z",
      role: "editor",
      token: "t",
      expiresAt: new Date(),
    } as any);
    expect(out.id).toBe("inv1");
    expect(lastCall?.table).toBe(invitations);
  });

  it("getInvitationByToken selects by token", async () => {
    nextResult = [{ id: "inv1" }];
    const s = await loadStorage();
    const out = await s.getInvitationByToken("t");
    expect(out?.id).toBe("inv1");
  });

  it("getOrgInvitations selects by org", async () => {
    nextResult = [{ id: "inv1" }];
    const s = await loadStorage();
    const out = await s.getOrgInvitations("o1");
    expect(out).toHaveLength(1);
  });

  it("acceptInvitation updates acceptedAt", async () => {
    const s = await loadStorage();
    await s.acceptInvitation("t", "u1");
    expect(lastCall?.kind).toBe("update");
    expect((lastCall?.set as any)?.acceptedAt).toBeInstanceOf(Date);
  });

  it("deleteInvitation deletes by id", async () => {
    const s = await loadStorage();
    await s.deleteInvitation("inv1");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(invitations);
  });
});

describe("DatabaseStorage clients & projects", () => {
  it("getClients selects from clients", async () => {
    nextResult = [{ id: "c1" }];
    const s = await loadStorage();
    const out = await s.getClients("o1");
    expect(out).toHaveLength(1);
  });

  it("getClient returns first row", async () => {
    nextResult = [{ id: "c1" }];
    const s = await loadStorage();
    const out = await s.getClient("c1", "o1");
    expect(out?.id).toBe("c1");
  });

  it("createClient inserts", async () => {
    nextResult = [{ id: "c1" }];
    const s = await loadStorage();
    const out = await s.createClient({ name: "n", organizationId: "o1" } as any);
    expect(out.id).toBe("c1");
  });

  it("updateClient updates and returns", async () => {
    nextResult = [{ id: "c1", industry: "Tech" }];
    const s = await loadStorage();
    const out = await s.updateClient("c1", { industry: "Tech" } as any, "o1");
    expect(out?.industry).toBe("Tech");
  });

  it("deleteClient is a no-op when client missing", async () => {
    nextResult = []; // getClient returns nothing
    const s = await loadStorage();
    await s.deleteClient("c-missing", "o1");
    // Only the initial getClient select happened
    const deletes = callLog.filter((c) => c.kind === "delete");
    expect(deletes).toHaveLength(0);
  });

  it("deleteClient cascades through projects when client exists", async () => {
    // Sequence of awaited results:
    //  1) getClient → [client]
    //  2) select projects → [project]
    //  3) deleteProject's getProject → [project]
    //  4..10) deletes for child rows, 11) delete project
    //  12) delete client
    let step = 0;
    const sequence: unknown[] = [
      [{ id: "c1", organizationId: "o1" }],
      [{ id: "p1", organizationId: "o1" }],
      [{ id: "p1", organizationId: "o1" }],
      [], [], [], [], [], [], [], [], [], [], [],
      [],
    ];
    Object.defineProperty(globalThis, "__nextResult__", { value: undefined, configurable: true });
    const realThen = (Object.getPrototypeOf({ then: () => {} }) as any).then;
    void realThen;

    const s = await loadStorage();

    // Re-route nextResult dynamically by patching makeChain via a Proxy on dbStub
    const origSelect = dbStub.select;
    const origInsert = dbStub.insert;
    const origUpdate = dbStub.update;
    const origDelete = dbStub.delete;
    function wrap(fn: any) {
      return (...args: any[]) => {
        nextResult = sequence[step++] ?? [];
        return fn(...args);
      };
    }
    (dbStub as any).select = wrap(origSelect);
    (dbStub as any).insert = wrap(origInsert);
    (dbStub as any).update = wrap(origUpdate);
    (dbStub as any).delete = wrap(origDelete);
    try {
      await s.deleteClient("c1", "o1");
    } finally {
      (dbStub as any).select = origSelect;
      (dbStub as any).insert = origInsert;
      (dbStub as any).update = origUpdate;
      (dbStub as any).delete = origDelete;
    }

    const deletes = callLog.filter((c) => c.kind === "delete");
    // 13 child-row deletes + 1 project delete (via deleteProject) + 1 client delete = 15
    expect(deletes.length).toBe(15);
  });

  it("getProjects, getProject, getProjectsByClient", async () => {
    const s = await loadStorage();

    nextResult = [{ id: "p1" }];
    expect(await s.getProjects("o1")).toHaveLength(1);

    nextResult = [{ id: "p1" }];
    expect((await s.getProject("p1", "o1"))?.id).toBe("p1");

    nextResult = [{ id: "p1" }];
    expect(await s.getProjectsByClient("c1", "o1")).toHaveLength(1);
  });

  it("createProject and updateProject", async () => {
    const s = await loadStorage();
    nextResult = [{ id: "p1" }];
    expect((await s.createProject({ name: "p", organizationId: "o1", clientId: "c1" } as any)).id).toBe("p1");

    nextResult = [{ id: "p1", name: "renamed" }];
    expect((await s.updateProject("p1", { name: "renamed" } as any, "o1"))?.name).toBe("renamed");
  });

  it("deleteProject no-op when project missing", async () => {
    nextResult = [];
    const s = await loadStorage();
    await s.deleteProject("none", "o1");
    expect(callLog.filter((c) => c.kind === "delete")).toHaveLength(0);
  });

  it("deleteProject deletes child rows and the project itself", async () => {
    const s = await loadStorage();
    // Sequence: getProject -> 13 child deletes -> delete project
    const sequence: unknown[] = [
      [{ id: "p1", organizationId: "o1" }],
      [], [], [], [], [], [], [], [], [], [], [],
    ];
    let step = 0;
    const origSelect = dbStub.select;
    const origDelete = dbStub.delete;
    function wrap(fn: any) {
      return (...args: any[]) => {
        nextResult = sequence[step++] ?? [];
        return fn(...args);
      };
    }
    (dbStub as any).select = wrap(origSelect);
    (dbStub as any).delete = wrap(origDelete);
    try {
      await s.deleteProject("p1", "o1");
    } finally {
      (dbStub as any).select = origSelect;
      (dbStub as any).delete = origDelete;
    }
    const deletes = callLog.filter((c) => c.kind === "delete");
    expect(deletes.length).toBe(14);
  });
});

describe("DatabaseStorage emission factors", () => {
  it("getEmissionFactors returns rows", async () => {
    nextResult = [{ id: "ef1" }];
    const s = await loadStorage();
    expect(await s.getEmissionFactors()).toHaveLength(1);
  });

  it("getEmissionFactor returns first row", async () => {
    nextResult = [{ id: "ef1" }];
    const s = await loadStorage();
    expect((await s.getEmissionFactor("ef1"))?.id).toBe("ef1");
  });

  it("createEmissionFactor inserts and returns row", async () => {
    nextResult = [{ id: "ef1" }];
    const s = await loadStorage();
    expect((await s.createEmissionFactor({} as any)).id).toBe("ef1");
  });

  it("bulkCreateEmissionFactors short-circuits empty array", async () => {
    const s = await loadStorage();
    expect(await s.bulkCreateEmissionFactors([])).toBe(0);
    expect(callLog.filter((c) => c.kind === "insert")).toHaveLength(0);
  });

  it("bulkCreateEmissionFactors batches inserts and counts", async () => {
    const s = await loadStorage();
    const items = Array.from({ length: 250 }).map((_, i) => ({ activityType: `a-${i}` })) as any;
    const inserted = await s.bulkCreateEmissionFactors(items);
    expect(inserted).toBe(250);
    // 100 + 100 + 50 = 3 batches
    expect(callLog.filter((c) => c.kind === "insert")).toHaveLength(3);
  });

  it("getEmissionFactorCount returns count or zero", async () => {
    const s = await loadStorage();
    nextResult = [{ count: 42 }];
    expect(await s.getEmissionFactorCount()).toBe(42);

    nextResult = [];
    expect(await s.getEmissionFactorCount()).toBe(0);
  });
});

describe("DatabaseStorage emission entries", () => {
  it("getEmissionEntries joins entries with projects", async () => {
    nextResult = [{ emission_entries: { id: "e1" } }];
    const s = await loadStorage();
    const out = await s.getEmissionEntries("o1");
    expect(out).toEqual([{ id: "e1" }]);
    expect(lastCall?.joinKind).toBe("inner");
  });

  it("getEmissionEntriesByProject joins and unwraps", async () => {
    nextResult = [{ emission_entries: { id: "e2" } }];
    const s = await loadStorage();
    const out = await s.getEmissionEntriesByProject("p1", "o1");
    expect(out).toEqual([{ id: "e2" }]);
  });

  it("getEmissionEntry joins entries with projects and unwraps", async () => {
    nextResult = [{ emission_entries: { id: "e1" } }];
    const s = await loadStorage();
    expect((await (s as any).getEmissionEntry("e1", "o1"))?.id).toBe("e1");
    expect(lastCall?.joinKind).toBe("inner");
  });

  it("createEmissionEntry inserts and returns row", async () => {
    nextResult = [{ id: "e1" }];
    const s = await loadStorage();
    expect((await s.createEmissionEntry({} as any)).id).toBe("e1");
  });

  it("updateEmissionEntry returns first row", async () => {
    nextResult = [{ id: "e1", activityData: 5 }];
    const s = await loadStorage();
    expect((await s.updateEmissionEntry("e1", { activityData: 5 } as any))?.activityData).toBe(5);
  });

  it("deleteEmissionEntry deletes by id", async () => {
    const s = await loadStorage();
    await s.deleteEmissionEntry("e1");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(emissionEntries);
  });
});

describe("DatabaseStorage audit logs", () => {
  it("getAuditLogs selects from audit_logs and orders by timestamp", async () => {
    nextResult = [{ id: "log1" }];
    const s = await loadStorage();
    const out = await s.getAuditLogs("o1");
    expect(out).toHaveLength(1);
    expect(lastCall?.ordered).toBe(true);
    expect(lastCall?.table).toBe(auditLogs);
  });

  it("getAuditLogsByProject scoped by org when provided", async () => {
    nextResult = [{ id: "log1" }];
    const s = await loadStorage();
    const out = await s.getAuditLogsByProject("p1", "o1");
    expect(out).toHaveLength(1);
  });

  it("getAuditLogsByProject without org filters by project only", async () => {
    nextResult = [{ id: "log1" }];
    const s = await loadStorage();
    const out = await s.getAuditLogsByProject("p1");
    expect(out).toHaveLength(1);
  });

  it("createAuditLog inserts and returns row", async () => {
    nextResult = [{ id: "log1" }];
    const s = await loadStorage();
    expect((await s.createAuditLog({} as any)).id).toBe("log1");
  });
});

describe("DatabaseStorage documents", () => {
  it("getDocuments left-joins projects and unwraps", async () => {
    nextResult = [{ documents: { id: "d1" } }];
    const s = await loadStorage();
    const out = await s.getDocuments("o1");
    expect(out).toEqual([{ id: "d1" }]);
    expect(lastCall?.joinKind).toBe("left");
  });

  it("getDocumentsByProject selects by project", async () => {
    nextResult = [{ id: "d1" }];
    const s = await loadStorage();
    expect(await s.getDocumentsByProject("p1")).toHaveLength(1);
  });

  it("getDocument returns first row", async () => {
    nextResult = [{ id: "d1" }];
    const s = await loadStorage();
    expect((await s.getDocument("d1"))?.id).toBe("d1");
  });

  it("createDocument inserts and returns row", async () => {
    nextResult = [{ id: "d1" }];
    const s = await loadStorage();
    expect((await s.createDocument({} as any)).id).toBe("d1");
  });

  it("deleteDocument deletes by id", async () => {
    const s = await loadStorage();
    await s.deleteDocument("d1");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(documents);
  });
});

describe("DatabaseStorage reduction targets", () => {
  it("getReductionTargets joins and unwraps", async () => {
    nextResult = [{ reduction_targets: { id: "t1" } }];
    const s = await loadStorage();
    const out = await s.getReductionTargets("o1");
    expect(out).toEqual([{ id: "t1" }]);
  });

  it("getReductionTargetsByProject selects by project", async () => {
    nextResult = [{ id: "t1" }];
    const s = await loadStorage();
    expect(await s.getReductionTargetsByProject("p1")).toHaveLength(1);
  });

  it("getReductionTarget returns first row", async () => {
    nextResult = [{ id: "t1" }];
    const s = await loadStorage();
    expect((await s.getReductionTarget("t1"))?.id).toBe("t1");
  });

  it("createReductionTarget inserts and returns row", async () => {
    nextResult = [{ id: "t1" }];
    const s = await loadStorage();
    expect((await s.createReductionTarget({} as any)).id).toBe("t1");
  });

  it("deleteReductionTarget deletes by id", async () => {
    const s = await loadStorage();
    await s.deleteReductionTarget("t1");
    expect(lastCall?.kind).toBe("delete");
    expect(lastCall?.table).toBe(reductionTargets);
  });
});

describe("storage singleton export", () => {
  it("exports a DatabaseStorage instance as `storage`", async () => {
    const mod = await import("../../server/storage");
    expect(mod.storage).toBeDefined();
    expect(typeof mod.storage.getOrganization).toBe("function");
  });
});
