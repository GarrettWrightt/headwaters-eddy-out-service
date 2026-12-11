import { describe, it, expect } from "vitest";
import { buildUploadCalendar, type CalendarInput } from "../../shared/calendar";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 1); // 2026-12-01

const project = (id: string, over: Partial<CalendarInput["projects"][number]> = {}) => ({
  id, name: `P-${id}`, clientName: "Acme", reportingPeriodEnd: null as string | null, lockedAt: null as Date | null, ...over,
});
const base = (over: Partial<CalendarInput> = {}): CalendarInput => ({
  now, projects: [project("a")], tasks: [], obligations: [], ...over,
});
const task = (over: Partial<CalendarInput["tasks"][number]> = {}) => ({
  id: "t1", projectId: "a", title: "Gas bills", status: "open", dueDate: new Date(now + 2 * DAY), assigneeName: "Sam", assigneeEmail: "s@x.com", ...over,
});
const oblig = (over: Partial<CalendarInput["obligations"][number]> = {}) => ({
  id: "o1", projectId: "a", regulationShort: "California SB 253", reportingYear: 2026, dueDate: new Date(now + 10 * DAY), status: "tracking", ...over,
});

describe("buildUploadCalendar", () => {
  it("puts an open data task's due date on the calendar with project context", () => {
    const items = buildUploadCalendar(base({ tasks: [task({ dueDate: new Date(Date.UTC(2026, 11, 20)) })] }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "data_due", date: "2026-12-20", title: "Gas bills",
      projectId: "a", projectName: "P-a", clientName: "Acme",
      href: "/projects/a/data-collection",
    });
    expect(items[0].detail).toMatch(/Data owed by Sam/);
  });

  it("keeps only open tasks that still have a due date", () => {
    const items = buildUploadCalendar(base({ tasks: [
      task({ id: "open", status: "open", dueDate: new Date(now + DAY) }),
      task({ id: "submitted", status: "submitted", dueDate: new Date(now + DAY) }),
      task({ id: "done", status: "done", dueDate: new Date(now + DAY) }),
      task({ id: "cancelled", status: "cancelled", dueDate: new Date(now + DAY) }),
      task({ id: "nodate", status: "open", dueDate: null }),
    ] }));
    expect(items.map((i) => i.id)).toEqual(["task:open"]);
  });

  it("notes when a task has no email, so no reminders will go out", () => {
    const [item] = buildUploadCalendar(base({ tasks: [task({ assigneeName: "Pat", assigneeEmail: null })] }));
    expect(item.detail).toMatch(/no email on file/);
  });

  it("grades tone by how close the date is", () => {
    const items = buildUploadCalendar(base({ tasks: [
      task({ id: "past", dueDate: new Date(now - DAY) }),
      task({ id: "soon", dueDate: new Date(now + 5 * DAY) }),
      task({ id: "far", dueDate: new Date(now + 60 * DAY) }),
    ] }));
    const tone = (id: string) => items.find((i) => i.id === `task:${id}`)!.tone;
    expect(tone("past")).toBe("overdue");
    expect(tone("soon")).toBe("soon");
    expect(tone("far")).toBe("upcoming");
  });

  it("tracks compliance filings but drops filed and not-applicable ones", () => {
    const items = buildUploadCalendar(base({ obligations: [
      oblig({ id: "tracking", status: "tracking", dueDate: new Date(now - 3 * DAY) }),
      oblig({ id: "filed", status: "filed" }),
      oblig({ id: "na", status: "not_applicable" }),
      oblig({ id: "nodate", status: "tracking", dueDate: null }),
    ] }));
    expect(items.map((i) => i.id)).toEqual(["oblig:tracking"]);
    expect(items[0]).toMatchObject({ kind: "compliance", tone: "overdue", href: "/compliance" });
    expect(items[0].title).toBe("File California SB 253 2026");
  });

  it("maps compliance urgency onto calendar tone (45-day due-soon window)", () => {
    const items = buildUploadCalendar(base({ obligations: [
      oblig({ id: "soon", dueDate: new Date(now + 30 * DAY) }),
      oblig({ id: "far", dueDate: new Date(now + 90 * DAY) }),
    ] }));
    expect(items.find((i) => i.id === "oblig:soon")!.tone).toBe("soon");
    expect(items.find((i) => i.id === "oblig:far")!.tone).toBe("upcoming");
  });

  it("marks each inventory's reporting-period close, done when locked", () => {
    const items = buildUploadCalendar(base({ projects: [
      project("open", { reportingPeriodEnd: "2026-12-31", lockedAt: null }),
      project("locked", { reportingPeriodEnd: "2025-12-31", lockedAt: new Date(now) }),
      project("nodate", { reportingPeriodEnd: null }),
    ] }));
    const periods = items.filter((i) => i.kind === "period_end");
    expect(periods.map((i) => i.projectId).sort()).toEqual(["locked", "open"]);
    expect(periods.find((i) => i.projectId === "open")).toMatchObject({ date: "2026-12-31", tone: "soon" });
    const locked = periods.find((i) => i.projectId === "locked")!;
    expect(locked.tone).toBe("done");
    expect(locked.detail).toMatch(/signed off and locked/);
  });

  it("returns items sorted by date ascending", () => {
    const items = buildUploadCalendar(base({
      projects: [project("a", { reportingPeriodEnd: "2026-12-31" })],
      tasks: [task({ id: "early", dueDate: new Date(Date.UTC(2026, 11, 3)) })],
      obligations: [oblig({ id: "mid", dueDate: new Date(Date.UTC(2026, 11, 15)) })],
    }));
    expect(items.map((i) => i.date)).toEqual(["2026-12-03", "2026-12-15", "2026-12-31"]);
  });

  it("drops items whose project is not in the roster, and handles an empty org", () => {
    expect(buildUploadCalendar(base())).toEqual([]);
    const items = buildUploadCalendar(base({ tasks: [task({ projectId: "ghost" })] }));
    expect(items).toEqual([]);
  });
});
