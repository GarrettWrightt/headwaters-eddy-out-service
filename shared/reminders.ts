/**
 * Reminder schedule for data collection tasks.
 *
 * With a due date: 3 days before, on the day, then every 3 days while overdue.
 * Without one: every 7 days after assignment. At most MAX_REMINDERS, and never
 * two within 20 hours (so a daily job plus a manual nudge cannot double-send).
 */
export const MAX_REMINDERS = 6;
const DAY = 86_400_000;

export interface RemindableTask {
  status: string;
  assigneeEmail: string | null;
  dueDate: Date | string | null;
  createdAt: Date | string | null;
  lastRemindedAt: Date | string | null;
  reminderCount: number;
}

const ms = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).getTime());

/** Scheduled reminder times, in ms, for a task. */
export function reminderSchedule(task: Pick<RemindableTask, "dueDate" | "createdAt">): number[] {
  const created = ms(task.createdAt) ?? Date.now();
  const due = ms(task.dueDate);
  const points: number[] = [];
  if (due != null) {
    if (due - 3 * DAY > created + DAY) points.push(due - 3 * DAY);
    points.push(due);
    for (let i = 1; points.length < MAX_REMINDERS + 2; i++) points.push(due + 3 * i * DAY);
  } else {
    for (let i = 1; i <= MAX_REMINDERS; i++) points.push(created + 7 * i * DAY);
  }
  return points;
}

export type ReminderKind = "upcoming" | "due" | "overdue" | "nudge";

/** Whether a reminder is due now, and which kind to send. */
export function reminderDue(task: RemindableTask, now = Date.now()): ReminderKind | null {
  if (task.status !== "open" || !task.assigneeEmail || task.reminderCount >= MAX_REMINDERS) return null;
  const last = ms(task.lastRemindedAt);
  if (last != null && now - last < 20 * 3_600_000) return null;
  const since = last ?? ms(task.createdAt) ?? 0;
  const point = reminderSchedule(task).find((p) => p > since && p <= now);
  if (point == null) return null;
  const due = ms(task.dueDate);
  if (due == null) return "nudge";
  if (now < due - DAY / 2) return "upcoming";
  if (now < due + DAY) return "due";
  return "overdue";
}
