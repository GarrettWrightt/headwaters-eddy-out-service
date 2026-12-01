import { describe, it, expect } from "vitest";
import { MAX_REMINDERS, reminderDue, reminderSchedule } from "../../shared/reminders";

const DAY = 86_400_000;
const t0 = Date.UTC(2026, 0, 1);
const task = (over: Record<string, unknown> = {}) => ({ status: "open", assigneeEmail: "a@example.com", dueDate: new Date(t0 + 10 * DAY), createdAt: new Date(t0), lastRemindedAt: null, reminderCount: 0, ...over }) as any;

describe("data task reminders", () => {
  it("schedules 3 days before, on the day, then every 3 days", () => {
    const s = reminderSchedule(task());
    expect(s.slice(0, 4)).toEqual([t0 + 7 * DAY, t0 + 10 * DAY, t0 + 13 * DAY, t0 + 16 * DAY]);
  });

  it("skips the early reminder when the due date is close to assignment", () => {
    expect(reminderSchedule(task({ dueDate: new Date(t0 + 3 * DAY) }))[0]).toBe(t0 + 3 * DAY);
  });

  it("sends the right kind at the right time, once", () => {
    expect(reminderDue(task(), t0 + 5 * DAY)).toBeNull();
    expect(reminderDue(task(), t0 + 7 * DAY + 3600_000)).toBe("upcoming");
    expect(reminderDue(task({ lastRemindedAt: new Date(t0 + 7 * DAY), reminderCount: 1 }), t0 + 8 * DAY)).toBeNull();
    expect(reminderDue(task({ lastRemindedAt: new Date(t0 + 7 * DAY), reminderCount: 1 }), t0 + 10 * DAY + 3600_000)).toBe("due");
    expect(reminderDue(task({ lastRemindedAt: new Date(t0 + 10 * DAY), reminderCount: 2 }), t0 + 13 * DAY + 3600_000)).toBe("overdue");
  });

  it("does not remind finished, unassigned or exhausted tasks, or twice in a day", () => {
    const late = t0 + 30 * DAY;
    expect(reminderDue(task({ status: "submitted" }), late)).toBeNull();
    expect(reminderDue(task({ assigneeEmail: null }), late)).toBeNull();
    expect(reminderDue(task({ reminderCount: MAX_REMINDERS }), late)).toBeNull();
    expect(reminderDue(task({ lastRemindedAt: new Date(late - 3600_000), reminderCount: 1 }), late)).toBeNull();
  });

  it("nudges weekly without a due date", () => {
    expect(reminderDue(task({ dueDate: null }), t0 + 6 * DAY)).toBeNull();
    expect(reminderDue(task({ dueDate: null }), t0 + 7 * DAY + 1)).toBe("nudge");
  });
});
