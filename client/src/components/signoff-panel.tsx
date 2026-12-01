import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Lock, Send, ShieldCheck, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project } from "@shared/schema";

const when = (d: Date | string | null) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

/**
 * Sign-off: a preparer submits the inventory, a different admin approves it
 * (which locks entries, boundary and instruments), and an admin can reopen it
 * with a reason that is kept in the audit trail.
 */
export function SignoffPanel({ project }: { project: Project }) {
  const { toast } = useToast();
  const { user, isAdmin, canWrite } = useAuth();
  const [note, setNote] = useState("");
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");
  const state = project.lockedAt ? "approved" : project.submittedAt ? "submitted" : "draft";

  const act = useMutation({
    mutationFn: async ({ action, body }: { action: "submit" | "approve" | "reopen"; body: Record<string, string> }) =>
      (await apiRequest("POST", `/api/projects/${project.id}/signoff/${action}`, body)).json(),
    onSuccess: (data: { selfApproved?: boolean }, { action }) => {
      for (const key of [["/api/projects"], ["/api/projects", project.id], ["/api/audit-logs"], ["/api/projects", project.id, "disclosures"]]) {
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

      {state === "draft" && canWrite && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the approver (scope covered, known gaps)" rows={2} className="sm:max-w-xl" />
          <Button size="sm" className="gap-1" disabled={act.isPending} onClick={() => act.mutate({ action: "submit", body: { note } })} data-testid="button-submit-signoff"><Send className="h-4 w-4" /> Submit for sign-off</Button>
        </div>
      )}
      {state === "submitted" && isAdmin && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="gap-1" disabled={act.isPending} onClick={() => act.mutate({ action: "approve", body: {} })} data-testid="button-approve-signoff"><Lock className="h-4 w-4" /> Approve and lock</Button>
          <Button size="sm" variant="outline" onClick={() => setReopening(true)}>Send back</Button>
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
