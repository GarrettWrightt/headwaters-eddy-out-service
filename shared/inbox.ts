/**
 * Action inbox: the things across all clients that need someone to act,
 * ranked so the most urgent appear first.
 */
export type InboxPriority = "high" | "medium" | "low";
export type InboxKind =
  | "task_answered" | "task_overdue" | "task_due_soon"
  | "supplier_responded" | "supplier_waiting"
  | "approval_needed" | "recalculation"
  | "share_expiring" | "not_started"
  | "compliance_overdue" | "compliance_due";

export interface InboxItem {
  id: string;
  kind: InboxKind;
  priority: InboxPriority;
  title: string;
  detail: string;
  projectId: string;
  projectName: string;
  clientName: string | null;
  href: string;
  date: string | null; // due date or event date, ISO
}

const DAY = 86_400_000;
const RANK: Record<InboxPriority, number> = { high: 0, medium: 1, low: 2 };

export interface InboxInput {
  now: number;
  userId: string;
  isAdmin: boolean;
  orgMemberCount: number;
  projects: Array<{ id: string; name: string; clientName: string | null; createdAt: Date | null; submittedAt: Date | null; submittedBy: string | null; lockedAt: Date | null; entryCount: number }>;
  tasks: Array<{ id: string; projectId: string; title: string; status: string; dueDate: Date | null; assigneeName: string | null; assigneeEmail: string | null; response: { submittedAt?: string } | null }>;
  supplierRequests: Array<{ id: string; projectId: string; supplierName: string; status: string; createdAt: Date | null; respondedAt: Date | null }>;
  shares: Array<{ id: string; projectId: string; label: string | null; expiresAt: Date | null; revokedAt: Date | null }>;
  recalculations: Array<{ projectId: string; message: string; deltaPct: number | null }>;
  obligations?: Array<{ id: string; projectId: string; regulationShort: string; reportingYear: number; dueDate: Date | null; urgency: string; daysLeft: number | null }>;
}

export function buildInbox(input: InboxInput): InboxItem[] {
  const { now } = input;
  const byId = new Map(input.projects.map((p) => [p.id, p]));
  const items: InboxItem[] = [];
  const push = (projectId: string, item: Omit<InboxItem, "projectId" | "projectName" | "clientName">) => {
    const p = byId.get(projectId);
    if (p) items.push({ ...item, projectId, projectName: p.name, clientName: p.clientName });
  };
  const fmt = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  for (const t of input.tasks) {
    const who = t.assigneeName || t.assigneeEmail || "the assignee";
    if (t.status === "submitted") {
      push(t.projectId, { id: `task:${t.id}`, kind: "task_answered", priority: "high", title: `Review: ${t.title}`, detail: `${who} answered${t.response?.submittedAt ? ` on ${fmt(t.response.submittedAt)}` : ""}. Enter the data and mark it done.`, href: `/projects/${t.projectId}/data-collection`, date: t.response?.submittedAt ?? null });
    } else if (t.status === "open" && t.dueDate) {
      const due = t.dueDate.getTime();
      if (due < now) push(t.projectId, { id: `task:${t.id}`, kind: "task_overdue", priority: "high", title: `Overdue: ${t.title}`, detail: `Due ${fmt(t.dueDate)} from ${who}. ${Math.floor((now - due) / DAY)} days late${t.assigneeEmail ? "; reminders are going out" : "; no email on file, so no reminders"}.`, href: `/projects/${t.projectId}/data-collection`, date: t.dueDate.toISOString() });
      else if (due - now <= 3 * DAY) push(t.projectId, { id: `task:${t.id}`, kind: "task_due_soon", priority: "medium", title: `Due soon: ${t.title}`, detail: `Due ${fmt(t.dueDate)} from ${who}.`, href: `/projects/${t.projectId}/data-collection`, date: t.dueDate.toISOString() });
    }
  }

  for (const r of input.supplierRequests) {
    if (r.status === "responded") push(r.projectId, { id: `supplier:${r.id}`, kind: "supplier_responded", priority: "high", title: `${r.supplierName} sent emissions data`, detail: "Apply it to replace the spend-based estimate.", href: `/projects/${r.projectId}/suppliers`, date: r.respondedAt?.toISOString() ?? null });
    else if (r.status === "sent" && r.createdAt && now - r.createdAt.getTime() > 14 * DAY) push(r.projectId, { id: `supplier:${r.id}`, kind: "supplier_waiting", priority: "low", title: `No answer from ${r.supplierName}`, detail: `Requested ${fmt(r.createdAt)}. Follow up or copy the link again.`, href: `/projects/${r.projectId}/suppliers`, date: r.createdAt.toISOString() });
  }

  for (const p of input.projects) {
    if (p.submittedAt && !p.lockedAt && input.isAdmin && (p.submittedBy !== input.userId || input.orgMemberCount <= 1)) {
      push(p.id, { id: `approval:${p.id}`, kind: "approval_needed", priority: "high", title: `Approve ${p.name}`, detail: `Submitted for sign-off ${fmt(p.submittedAt)}.`, href: `/projects/${p.id}`, date: p.submittedAt.toISOString() });
    }
    if (p.entryCount === 0 && p.createdAt && now - p.createdAt.getTime() > 14 * DAY) {
      push(p.id, { id: `empty:${p.id}`, kind: "not_started", priority: "low", title: `${p.name} has no data yet`, detail: `Created ${fmt(p.createdAt)}. Send data requests to get it moving.`, href: `/projects/${p.id}/data-collection`, date: p.createdAt.toISOString() });
    }
  }

  for (const r of input.recalculations) {
    push(r.projectId, { id: `recalc:${r.projectId}`, kind: "recalculation", priority: "medium", title: "Base-year recalculation flagged", detail: r.message, href: `/projects/${r.projectId}`, date: null });
  }

  for (const s of input.shares) {
    if (s.revokedAt || !s.expiresAt) continue;
    const left = s.expiresAt.getTime() - now;
    if (left > 0 && left <= 7 * DAY) push(s.projectId, { id: `share:${s.id}`, kind: "share_expiring", priority: "low", title: `Client link expires ${fmt(s.expiresAt)}`, detail: `${s.label || "A client link"} stops working in ${Math.ceil(left / DAY)} day(s). Create a new one if the client still needs it.`, href: `/projects/${s.projectId}`, date: s.expiresAt.toISOString() });
  }

  for (const o of input.obligations ?? []) {
    if (o.urgency === "overdue") push(o.projectId, { id: `oblig:${o.id}`, kind: "compliance_overdue", priority: "high", title: `Overdue filing: ${o.regulationShort} ${o.reportingYear}`, detail: `Due ${o.dueDate ? fmt(o.dueDate) : "date not set"}${o.daysLeft != null ? `, ${Math.abs(o.daysLeft)} days ago` : ""}. Confirm the date and file, or mark it filed or not applicable.`, href: `/compliance`, date: o.dueDate ? o.dueDate.toISOString() : null });
    else if (o.urgency === "due_soon") push(o.projectId, { id: `oblig:${o.id}`, kind: "compliance_due", priority: "medium", title: `Filing due soon: ${o.regulationShort} ${o.reportingYear}`, detail: `Due ${o.dueDate ? fmt(o.dueDate) : "date not set"}${o.daysLeft != null ? ` (${o.daysLeft} days)` : ""}.`, href: `/compliance`, date: o.dueDate ? o.dueDate.toISOString() : null });
  }

  return items.sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.date ?? "9").localeCompare(b.date ?? "9"));
}
