import { describe, it, expect } from "vitest";
import { buildInbox, type InboxInput } from "../../shared/inbox";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 1);
const project = (id: string, over: Partial<InboxInput["projects"][number]> = {}) => ({ id, name: `P-${id}`, clientName: "Acme", createdAt: new Date(now - 30 * DAY), submittedAt: null, submittedBy: null, lockedAt: null, entryCount: 5, ...over });
const base = (over: Partial<InboxInput> = {}): InboxInput => ({ now, userId: "me", isAdmin: true, orgMemberCount: 2, projects: [project("a")], tasks: [], supplierRequests: [], shares: [], recalculations: [], ...over });

describe("action inbox", () => {
  it("ranks answers and overdue items above upcoming ones", () => {
    const items = buildInbox(base({ tasks: [
      { id: "t1", projectId: "a", title: "Gas bills", status: "open", dueDate: new Date(now + 2 * DAY), assigneeName: "Sam", assigneeEmail: "s@x.com", response: null },
      { id: "t2", projectId: "a", title: "Fuel", status: "open", dueDate: new Date(now - 4 * DAY), assigneeName: null, assigneeEmail: null, response: null },
      { id: "t3", projectId: "a", title: "GL export", status: "submitted", dueDate: null, assigneeName: "Pat", assigneeEmail: null, response: { submittedAt: new Date(now - DAY).toISOString() } },
      { id: "t4", projectId: "a", title: "Done thing", status: "done", dueDate: new Date(now - 9 * DAY), assigneeName: null, assigneeEmail: null, response: null },
    ] }));
    expect(items.map((i) => i.kind)).toEqual(["task_overdue", "task_answered", "task_due_soon"]);
    expect(items[0].detail).toMatch(/4 days late; no email on file/);
    expect(items[0]).toMatchObject({ projectName: "P-a", clientName: "Acme" });
  });

  it("asks only a different admin to approve, unless they are the only member", () => {
    const submitted = project("a", { submittedAt: new Date(now - DAY), submittedBy: "me" });
    expect(buildInbox(base({ projects: [submitted] })).some((i) => i.kind === "approval_needed")).toBe(false);
    expect(buildInbox(base({ projects: [submitted], orgMemberCount: 1 })).some((i) => i.kind === "approval_needed")).toBe(true);
    expect(buildInbox(base({ projects: [project("a", { submittedAt: new Date(now - DAY), submittedBy: "other" })], isAdmin: false })).length).toBe(0);
  });

  it("covers suppliers, recalculation, expiring links and stalled inventories", () => {
    const items = buildInbox(base({
      projects: [project("a"), project("b", { entryCount: 0 })],
      supplierRequests: [
        { id: "s1", projectId: "a", supplierName: "Acme Steel", status: "responded", createdAt: new Date(now - 5 * DAY), respondedAt: new Date(now - DAY) },
        { id: "s2", projectId: "a", supplierName: "Slow Co", status: "sent", createdAt: new Date(now - 20 * DAY), respondedAt: null },
      ],
      shares: [{ id: "x", projectId: "a", label: "CFO", expiresAt: new Date(now + 3 * DAY), revokedAt: null }, { id: "y", projectId: "a", label: null, expiresAt: new Date(now + 30 * DAY), revokedAt: null }],
      recalculations: [{ projectId: "a", message: "Total changed +8%", deltaPct: 8 }],
    }));
    expect(items.map((i) => i.kind).sort()).toEqual(["not_started", "recalculation", "share_expiring", "supplier_responded", "supplier_waiting"]);
    expect(items[0].kind).toBe("supplier_responded");
  });
});
