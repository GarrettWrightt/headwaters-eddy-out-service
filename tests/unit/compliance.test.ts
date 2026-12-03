import { describe, it, expect } from "vitest";
import { REGULATIONS, regulationById, suggestDueDate, obligationUrgency } from "../../shared/compliance";

describe("compliance engine", () => {
  it("has a catalog keyed by id", () => {
    expect(REGULATIONS.length).toBeGreaterThanOrEqual(6);
    expect(regulationById("sb253")?.shortName).toBe("California SB 253");
    expect(new Set(REGULATIONS.map((r) => r.id)).size).toBe(REGULATIONS.length);
  });

  it("suggests a due date in the year after the reporting year", () => {
    const sb = suggestDueDate(regulationById("sb253")!, 2025);
    expect(sb.getUTCFullYear()).toBe(2026);
    expect(sb.getUTCMonth()).toBe(5); // June (Dec + 6 months)
    expect(sb.getUTCDate()).toBe(30);
    const secr = suggestDueDate(regulationById("secr")!, 2025);
    expect(secr.getUTCFullYear()).toBe(2026);
    expect(secr.getUTCMonth()).toBe(8); // September
  });

  it("classifies urgency by days left and status", () => {
    const now = Date.UTC(2026, 0, 1);
    expect(obligationUrgency({ status: "tracking", dueDate: new Date(Date.UTC(2025, 11, 1)) }, now).urgency).toBe("overdue");
    expect(obligationUrgency({ status: "tracking", dueDate: new Date(Date.UTC(2026, 0, 20)) }, now)).toMatchObject({ urgency: "due_soon", daysLeft: 19 });
    expect(obligationUrgency({ status: "tracking", dueDate: new Date(Date.UTC(2026, 6, 1)) }, now).urgency).toBe("upcoming");
    expect(obligationUrgency({ status: "filed", dueDate: new Date(Date.UTC(2025, 11, 1)) }, now).urgency).toBe("filed");
    expect(obligationUrgency({ status: "not_applicable", dueDate: null }, now).urgency).toBe("not_applicable");
  });
});
