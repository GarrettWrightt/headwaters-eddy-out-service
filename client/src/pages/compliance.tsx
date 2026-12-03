import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, CalendarClock, Check, Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project } from "@shared/schema";

interface Obligation {
  id: string; regulationId: string; reportingYear: number; dueDate: string | null; status: string; notes: string | null;
  regulation: { shortName: string; name: string; jurisdiction: string; coverage: string; url: string };
  urgency: "overdue" | "due_soon" | "upcoming" | "filed" | "not_applicable"; daysLeft: number | null;
  projectName?: string; clientName?: string | null;
}
interface Reg { id: string; name: string; shortName: string; jurisdiction: string; authority: string; summary: string; coverage: string; frequency: string; url: string }

const URGENCY: Record<string, { label: string; className: string }> = {
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-300 dark:border-red-900" },
  due_soon: { label: "Due soon", className: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900" },
  upcoming: { label: "Upcoming", className: "text-muted-foreground" },
  filed: { label: "Filed", className: "bg-primary/15 text-primary border-primary/30" },
  not_applicable: { label: "Not applicable", className: "text-muted-foreground" },
};
const STATUS = [["tracking", "Tracking"], ["in_progress", "In progress"], ["filed", "Filed"], ["not_applicable", "Not applicable"]] as const;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" }) : "Not set");

/** Climate-disclosure deadlines across every client, most urgent first. */
export default function Compliance() {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const { data, isLoading } = useQuery<{ obligations: Obligation[]; counts: { overdue: number; dueSoon: number } }>({ queryKey: ["/api/compliance"] });
  const [adding, setAdding] = useState(false);

  const invalidate = () => { queryClient.invalidateQueries({ queryKey: ["/api/compliance"] }); queryClient.invalidateQueries({ queryKey: ["/api/inbox"] }); };
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: Record<string, unknown> }) => (await apiRequest("PATCH", `/api/obligations/${id}`, body)).json(),
    onSuccess: invalidate, onError: (e: Error) => toast({ title: "Could not update", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({ mutationFn: async (id: string) => apiRequest("DELETE", `/api/obligations/${id}`), onSuccess: invalidate });

  const rows = data?.obligations ?? [];
  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><CalendarClock className="h-6 w-6 text-primary" /> Compliance deadlines</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl">Every filing you track across all clients, sorted by what is due first. Headwaters reminds you in the inbox before each date. Confirm dates with the regulator; they change.</p>
        </div>
        {canWrite && <Button className="gap-1" onClick={() => setAdding(true)} data-testid="button-add-obligation"><Plus className="h-4 w-4" /> Track a filing</Button>}
      </div>

      {data && (data.counts.overdue > 0 || data.counts.dueSoon > 0) && (
        <div className="flex flex-wrap gap-3">
          {data.counts.overdue > 0 && <Badge variant="outline" className={`${URGENCY.overdue.className} text-sm px-3 py-1`}>{data.counts.overdue} overdue</Badge>}
          {data.counts.dueSoon > 0 && <Badge variant="outline" className={`${URGENCY.due_soon.className} text-sm px-3 py-1`}>{data.counts.dueSoon} due within 45 days</Badge>}
        </div>
      )}

      {isLoading && <Skeleton className="h-40" />}
      {!isLoading && rows.length === 0 && (
        <Card><CardContent className="py-12 text-center space-y-2">
          <CalendarClock className="h-10 w-10 text-muted-foreground mx-auto" />
          <p className="font-medium">No filings tracked yet.</p>
          <p className="text-sm text-muted-foreground">Add the regulations each client must file, such as California SB 253 or the EU CSRD, and never miss a date.</p>
        </CardContent></Card>
      )}

      <div className="space-y-2">
        {rows.map((o) => (
          <Card key={o.id} data-testid={`obligation-${o.id}`}>
            <CardContent className="py-3 flex flex-wrap items-center gap-3">
              <AlertTriangle className={`h-5 w-5 shrink-0 ${o.urgency === "overdue" ? "text-red-600 dark:text-red-400" : o.urgency === "due_soon" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />
              <div className="flex-1 min-w-[220px]">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={o.regulation.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{o.regulation.shortName} {o.reportingYear}</a>
                  <Badge variant="outline" className={URGENCY[o.urgency].className}>{URGENCY[o.urgency].label}{o.daysLeft != null && o.urgency !== "filed" ? ` · ${o.daysLeft < 0 ? `${Math.abs(o.daysLeft)}d ago` : `${o.daysLeft}d`}` : ""}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{o.clientName ? `${o.clientName} · ` : ""}{o.projectName} · {o.regulation.jurisdiction} · due {fmtDate(o.dueDate)}</p>
              </div>
              {canWrite && (
                <div className="flex items-center gap-2">
                  <Select value={o.status} onValueChange={(v) => update.mutate({ id: o.id, body: { status: v } })}>
                    <SelectTrigger className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUS.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input type="date" className="h-8 w-[150px] text-xs" defaultValue={o.dueDate ? o.dueDate.slice(0, 10) : ""} onBlur={(e) => { if (e.target.value && e.target.value !== (o.dueDate?.slice(0, 10) ?? "")) update.mutate({ id: o.id, body: { dueDate: e.target.value } }); }} />
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove.mutate(o.id)} aria-label="Stop tracking"><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <AddObligationDialog open={adding} onOpenChange={setAdding} onDone={invalidate} />
    </div>
  );
}

function AddObligationDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { toast } = useToast();
  const { data: projects = [] } = useQuery<Project[]>({ queryKey: ["/api/projects"], enabled: open });
  const { data: regs = [] } = useQuery<Reg[]>({ queryKey: ["/api/compliance/regulations"], enabled: open });
  const [projectId, setProjectId] = useState("");
  const [regId, setRegId] = useState("");
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/obligations`, { regulationId: regId })).json(),
    onSuccess: () => { onDone(); onOpenChange(false); setRegId(""); toast({ title: "Filing tracked", description: "A suggested due date was set. Confirm it against the regulator." }); },
    onError: (e: Error) => toast({ title: "Could not add", description: e.message, variant: "destructive" }),
  });
  const reg = regs.find((r) => r.id === regId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Track a filing</DialogTitle><DialogDescription>Pick the inventory and the regulation. Headwaters suggests a due date you can adjust.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Inventory</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger data-testid="select-obligation-project"><SelectValue placeholder="Select a project" /></SelectTrigger>
              <SelectContent>{projects.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Regulation</Label>
            <Select value={regId} onValueChange={setRegId}>
              <SelectTrigger data-testid="select-obligation-reg"><SelectValue placeholder="Select a regulation" /></SelectTrigger>
              <SelectContent>{regs.map((r) => <SelectItem key={r.id} value={r.id}>{r.shortName} · {r.jurisdiction}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {reg && <p className="text-xs text-muted-foreground">{reg.summary} Covers {reg.coverage.toLowerCase()}. {reg.frequency} filing.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!projectId || !regId || create.isPending} onClick={() => create.mutate()} data-testid="button-create-obligation">{create.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Track</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
