/**
 * Upload calendar: every dated thing an inventory owes, on one timeline.
 *
 * It gathers the deadlines that already live in the app — data-collection task
 * due dates, compliance filing dates, and each inventory's reporting-period
 * close — and tags each with how close it is, so a month view and an agenda can
 * render them. It computes nothing new and stores nothing; it reshapes what the
 * tasks, obligations and projects already hold.
 */
import { obligationUrgency } from "./compliance";

export type CalendarTone = "overdue" | "soon" | "upcoming" | "done";
export type CalendarKind = "data_due" | "compliance" | "period_end";

export interface CalendarItem {
  id: string;
  kind: CalendarKind;
  date: string; // yyyy-mm-dd (the day the thing is due)
  title: string;
  detail: string;
  projectId: string;
  projectName: string;
  clientName: string | null;
  href: string;
  tone: CalendarTone;
}

const DAY = 86_400_000;

export interface CalendarInput {
  now: number;
  projects: Array<{ id: string; name: string; clientName: string | null; reportingPeriodEnd: string | null; lockedAt: Date | null }>;
  tasks: Array<{ id: string; projectId: string; title: string; status: string; dueDate: Date | null; assigneeName: string | null; assigneeEmail: string | null }>;
  obligations: Array<{ id: string; projectId: string; regulationShort: string; reportingYear: number; dueDate: Date | null; status: string }>;
}

/** The calendar works in whole days; a Date or an ISO string collapses to yyyy-mm-dd. */
const dayStr = (d: Date | string): string => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const dayMs = (iso: string): number => new Date(`${iso}T00:00:00Z`).getTime();

function toneFor(dateMs: number, now: number, soonDays: number): CalendarTone {
  const daysLeft = Math.ceil((dateMs - now) / DAY);
  if (daysLeft < 0) return "overdue";
  if (daysLeft <= soonDays) return "soon";
  return "upcoming";
}

export function buildUploadCalendar(input: CalendarInput): CalendarItem[] {
  const { now } = input;
  const byId = new Map(input.projects.map((p) => [p.id, p]));
  const items: CalendarItem[] = [];
  const push = (projectId: string, item: Omit<CalendarItem, "projectId" | "projectName" | "clientName">) => {
    const p = byId.get(projectId);
    if (p) items.push({ ...item, projectId, projectName: p.name, clientName: p.clientName });
  };

  // Data-collection requests still owed: an open task with a due date is a day
  // someone must deliver data by. Submitted, done and cancelled tasks leave the
  // calendar — there is nothing left to upload.
  for (const t of input.tasks) {
    if (t.status !== "open" || !t.dueDate) continue;
    const date = dayStr(t.dueDate);
    const who = t.assigneeName || t.assigneeEmail || "someone on the team";
    push(t.projectId, {
      id: `task:${t.id}`, kind: "data_due", date,
      title: t.title,
      detail: `Data owed by ${who}${t.assigneeEmail ? "" : " — no email on file, so no reminders go out"}.`,
      href: `/projects/${t.projectId}/data-collection`,
      tone: toneFor(dayMs(date), now, 14),
    });
  }

  // Compliance filings you still have to make. Filed and not-applicable ones are
  // settled, so they stay off the calendar.
  for (const o of input.obligations) {
    if (o.status === "filed" || o.status === "not_applicable" || !o.dueDate) continue;
    const date = dayStr(o.dueDate);
    const urgency = obligationUrgency({ status: o.status, dueDate: o.dueDate }, now).urgency;
    const tone: CalendarTone = urgency === "overdue" ? "overdue" : urgency === "due_soon" ? "soon" : "upcoming";
    push(o.projectId, {
      id: `oblig:${o.id}`, kind: "compliance", date,
      title: `File ${o.regulationShort} ${o.reportingYear}`,
      detail: "Confirm the date with the regulator, then file it or mark it not applicable.",
      href: `/compliance`,
      tone,
    });
  }

  // Each inventory's reporting-period close: the day the measured year ends,
  // after which you can finish collecting and sign off.
  for (const p of input.projects) {
    if (!p.reportingPeriodEnd) continue;
    const date = dayStr(p.reportingPeriodEnd);
    push(p.id, {
      id: `period:${p.id}`, kind: "period_end", date,
      title: "Reporting period closes",
      detail: p.lockedAt ? "This inventory is signed off and locked." : "Collect the last of the year's data, then review and sign off.",
      href: `/projects/${p.id}`,
      tone: p.lockedAt ? "done" : toneFor(dayMs(date), now, 30),
    });
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
