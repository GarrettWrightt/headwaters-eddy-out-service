import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertCircle, AlertTriangle, Check, Circle, History, Loader2, Lock, Send, ShieldCheck, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useInventorySetup } from "@/hooks/use-inventory-setup";
import { signoffReadiness, type ReadinessItem, type SetupStepStatus } from "@/lib/inventory-workflow";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project } from "@shared/schema";
import type { RecalculationAssessment } from "@shared/recalculation";
import { boundaryTargets, boundaryStatuses, type InventoryBoundary } from "@shared/inventory-boundary";

/**
 * A concise preparer's note drafted from the recorded boundary: which scopes and
 * categories management marked in, and which it excluded and why. Returns "" when
 * no boundary decisions exist, so the field stays empty rather than guessing.
 */
function boundaryDraftNote(boundary?: InventoryBoundary | null): string {
  if (!boundary) return "";
  const decided = boundaryTargets.filter((t) => boundary[t.key]);
  if (!decided.length) return "";
  const covered = decided.filter((t) => boundary[t.key]!.status === "applicable").map((t) => t.label);
  const left = decided
    .filter((t) => boundary[t.key]!.status === "not_relevant" || boundary[t.key]!.status === "excluded")
    .map((t) => {
      const d = boundary[t.key]!;
      return `${t.label} (${boundaryStatuses[d.status]}${d.reason ? `: ${d.reason}` : ""})`;
    });
  const parts: string[] = [];
  if (covered.length) parts.push(`Scope covered: ${covered.join(", ")}.`);
  if (left.length) parts.push(`Excluded or not relevant: ${left.join("; ")}.`);
  return parts.join(" ");
}

const READINESS_ICON = { done: Check, attention: AlertCircle, todo: Circle, loading: Loader2 } as const;
const READINESS_CLASS: Record<SetupStepStatus, string> = {
  done: "text-primary",
  attention: "text-amber-600 dark:text-amber-400",
  todo: "text-muted-foreground/60",
  loading: "text-muted-foreground",
};

/**
 * What to settle before signing off, from the same setup steps the stepper
 * shows. It informs the decision; the submit and approve buttons stay enabled,
 * and the server keeps its own gate (an inventory needs entries to submit).
 */
function ReadinessChecklist({ items, openCount, ready }: { items: ReadinessItem[]; openCount: number; ready: boolean }) {
  return (
    <div className="rounded-md border bg-muted/30 p-3" data-testid="signoff-readiness">
      <p className="mb-2 text-xs font-medium">
        {ready
          ? "Everything's in place to sign off."
          : `${openCount} ${openCount === 1 ? "thing is" : "things are"} still open — you can sign off anyway, or settle them first.`}
      </p>
      <ul className="space-y-1.5">
        {items.map((item) => {
          const Icon = READINESS_ICON[item.status];
          const open = item.status === "attention" || item.status === "todo";
          return (
            <li key={item.key} className="flex items-start gap-2 text-xs" data-testid={`readiness-${item.key}`}>
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${READINESS_CLASS[item.status]} ${item.status === "loading" ? "animate-spin" : ""}`} />
              <span className="min-w-0 flex-1">
                <span className={open ? "font-medium text-foreground" : "text-muted-foreground"}>{item.label}</span>
                <span className="text-muted-foreground"> — {item.detail}</span>
                {open && <Link href={item.href} className="ml-1 font-medium text-primary underline underline-offset-2" data-testid={`readiness-link-${item.key}`}>Open</Link>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const when = (d: Date | string | null) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

/**
 * Sign-off: a preparer submits the inventory, a different admin approves it
 * (which locks entries, boundary and instruments), and an admin can reopen it
 * with a reason that is kept in the audit trail.
 */
export function SignoffPanel({ project }: { project: Project }) {
  const { toast } = useToast();
  const { user, isAdmin, canWrite } = useAuth();
  const boundaryDraft = useMemo(() => boundaryDraftNote(project.inventoryBoundary as InventoryBoundary | null), [project.inventoryBoundary]);
  const [note, setNote] = useState(() => boundaryDraft);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");
  const state = project.lockedAt ? "approved" : project.submittedAt ? "submitted" : "draft";
  // After a reopen, compare the live totals with the last signed-off snapshot.
  const { data: recalc } = useQuery<RecalculationAssessment>({
    queryKey: ["/api/projects", project.id, "recalculation"],
    enabled: !!project.signoffSnapshot && state !== "approved",
  });
  const readiness = signoffReadiness(useInventorySetup(project).steps);

  const act = useMutation({
    mutationFn: async ({ action, body }: { action: "submit" | "approve" | "reopen"; body: Record<string, string> }) =>
      (await apiRequest("POST", `/api/projects/${project.id}/signoff/${action}`, body)).json(),
    onSuccess: (data: { selfApproved?: boolean }, { action }) => {
      for (const key of [["/api/projects"], ["/api/projects", project.id], ["/api/audit-logs"], ["/api/projects", project.id, "disclosures"], ["/api/projects", project.id, "recalculation"], ["/api/portfolio"]]) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      setNote(""); setReason(""); setReopening(false);
      toast({
        title: action === "submit" ? "Submitted for sign-off" : action === "approve" ? "Signed off and locked" : "Inventory reopened",
        description: action === "approve" && data.selfApproved ? "Recorded as self-approved because you are the only member of this organisation." : undefined,
      });
    },
    onError: (e: Error) => toast({ title: "Sign-off action failed", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="rounded-lg border p-4 space-y-3" data-testid="panel-signoff">
      <div className="flex flex-wrap items-center gap-2">
        {state === "approved" ? <Lock className="h-4 w-4 text-primary" /> : state === "submitted" ? <Send className="h-4 w-4 text-amber-600" /> : <ShieldCheck className="h-4 w-4 text-muted-foreground" />}
        <span className="font-medium">Sign-off</span>
        <Badge variant={state === "approved" ? "default" : "secondary"} data-testid="badge-signoff-state">
          {state === "approved" ? "Signed off and locked" : state === "submitted" ? "Awaiting approval" : "Draft"}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {state === "approved" && `Locked ${when(project.lockedAt)}${project.lockedBy === user?.id ? " by you" : ""}.`}
          {state === "submitted" && `Submitted ${when(project.submittedAt)}${project.submittedBy === user?.id ? " by you" : ""}.`}
          {state === "draft" && "Submit when the inventory is complete. A different admin approves and locks it."}
        </span>
      </div>
      {project.signoffNote && state !== "draft" && <p className="text-xs text-muted-foreground">Preparer's note: {project.signoffNote}</p>}
      {recalc && state !== "approved" && recalc.status !== "no_snapshot" && (
        <div
          className={`flex gap-2 rounded-md border p-3 text-sm ${recalc.status === "significant" ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200" : "bg-muted/40"}`}
          data-testid="panel-recalculation"
        >
          {recalc.status === "significant" ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> : <History className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />}
          <div className="space-y-1">
            <p className="font-medium">{recalc.status === "significant" ? (recalc.isBaseYear ? "Base-year recalculation needed" : "Significant restatement") : "Changes since the last sign-off"}</p>
            <p className="text-xs">{recalc.message}</p>
            {recalc.status !== "unchanged" && (
              <p className="text-xs text-muted-foreground">
                {recalc.byScope.filter((s) => Math.abs(s.deltaT) >= 0.0005).map((s) => `${s.scope} ${s.deltaT > 0 ? "+" : ""}${s.deltaT.toFixed(2)} t`).join(" · ")}
              </p>
            )}
          </div>
        </div>
      )}

      {state === "draft" && canWrite && (
        <div className="space-y-3">
          <ReadinessChecklist {...readiness} />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="space-y-1 sm:max-w-xl sm:flex-1">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the approver (scope covered, known gaps)" rows={3} data-testid="input-signoff-note" />
              {boundaryDraft && (
                <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="signoff-note-prefilled">
                  <ShieldCheck className="h-3 w-3 shrink-0" /> Drafted from your reporting boundary. Edit or clear it before you submit.
                </p>
              )}
            </div>
            <Button size="sm" className="gap-1" disabled={act.isPending} onClick={() => act.mutate({ action: "submit", body: { note } })} data-testid="button-submit-signoff"><Send className="h-4 w-4" /> Submit for sign-off</Button>
          </div>
        </div>
      )}
      {state === "submitted" && isAdmin && (
        <div className="space-y-3">
          <ReadinessChecklist {...readiness} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="gap-1" disabled={act.isPending} onClick={() => act.mutate({ action: "approve", body: {} })} data-testid="button-approve-signoff"><Lock className="h-4 w-4" /> Approve and lock</Button>
            <Button size="sm" variant="outline" onClick={() => setReopening(true)}>Send back</Button>
          </div>
        </div>
      )}
      {state === "approved" && isAdmin && !reopening && (
        <Button size="sm" variant="outline" className="gap-1" onClick={() => setReopening(true)} data-testid="button-reopen"><Unlock className="h-4 w-4" /> Reopen</Button>
      )}
      {reopening && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this being reopened? (kept in the audit trail)" rows={2} className="sm:max-w-xl" />
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setReopening(false)}>Cancel</Button>
            <Button size="sm" disabled={act.isPending || reason.trim().length < 10} onClick={() => act.mutate({ action: "reopen", body: { reason } })} data-testid="button-confirm-reopen">Reopen</Button>
          </div>
        </div>
      )}
    </div>
  );
}
