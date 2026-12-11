import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, BellRing, Check, ClipboardList, Copy, ExternalLink, FileText, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { downloadChecklistPdf } from "@/lib/download";
import { scopeCategories, type DataTask, type Project } from "@shared/schema";

type Row = DataTask & { link: string; nextReminderAt: string | null; overdue: boolean };
const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  open: { label: "Waiting", variant: "secondary" }, submitted: { label: "Answered", variant: "default" },
  done: { label: "Done", variant: "outline" }, cancelled: { label: "Cancelled", variant: "outline" },
};
const allCategories = [1, 2, 3].flatMap((s) => scopeCategories[s as 1 | 2 | 3].filter((c) => !c.key.startsWith("renewable") && c.key !== "green_tariff").map((c) => ({ ...c, scope: s })));
const date = (d: string | Date | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" }) : "");

// Common requests a consultant sends at the start of an inventory.
const TEMPLATES = [
  { title: "Electricity bills for the reporting year", details: "All 12 monthly bills for every metered site, showing kWh used.", scopeCategory: "purchased_electricity" },
  { title: "Natural gas or heating fuel bills", details: "Monthly bills showing therms, kWh or gallons for each site.", scopeCategory: "stationary_combustion" },
  { title: "Fleet fuel records", details: "Fuel card export or receipts with litres or gallons by fuel type.", scopeCategory: "mobile_combustion" },
  { title: "Refrigerant service logs", details: "HVAC and refrigeration service records showing refrigerant type and kg added.", scopeCategory: "fugitive_emissions" },
  { title: "Business travel report", details: "Travel agency or expense report with flights (origin, destination, class), hotel nights and car rental.", scopeCategory: "cat6_business_travel" },
  { title: "General ledger export", details: "Full-year GL or P&L detail as CSV or Excel, from QuickBooks, Xero or your accounting tool.", scopeCategory: "cat1_purchased_goods" },
  { title: "Waste hauler reports", details: "Tonnes collected by waste stream (landfill, recycling, compost).", scopeCategory: "cat5_waste" },
];

/** Data collection: assign data items to people, track answers, and let reminders chase them. */
export default function DataTasks() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = ["/api/projects", id, "data-tasks"];
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const { data: rows = [], isLoading } = useQuery<Row[]>({ queryKey: key });
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<(typeof TEMPLATES)[number] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const scopeCatLabel = (k?: string | null) => allCategories.find((c) => c.key === k)?.label ?? null;
  const downloadChecklist = async () => {
    const active = rows.filter((r) => r.status !== "cancelled");
    if (!active.length) { toast({ title: "No requests to export yet", variant: "destructive" }); return; }
    const groups: Array<[string, Row[]]> = [
      ["Waiting on a response", active.filter((r) => r.status === "open")],
      ["Answered, to review", active.filter((r) => r.status === "submitted")],
      ["Done", active.filter((r) => r.status === "done")],
    ];
    const sections = groups.filter(([, rs]) => rs.length).map(([heading, rs]) => ({
      heading,
      items: rs.map((r) => ({
        title: r.title,
        badges: [scopeCatLabel(r.scopeCategory), r.dueDate ? `Due ${date(r.dueDate)}` : null, r.overdue ? "Overdue" : null].filter(Boolean) as string[],
        why: r.details || undefined,
        where: [r.assigneeName || r.assigneeEmail ? `Assigned to ${r.assigneeName || r.assigneeEmail}` : "Not yet assigned to anyone"],
      })),
    }));
    setDownloadingPdf(true);
    try {
      await downloadChecklistPdf({
        title: "Data Collection Requests",
        subtitle: [project?.name, String(new Date().getFullYear())].filter(Boolean).join(" · "),
        intro: `Data requested for this inventory. ${active.length} request${active.length !== 1 ? "s" : ""} in total. Tick each one as it comes in.`,
        sections,
      }, "data-collection-requests.pdf");
    } catch (e) {
      toast({ title: "Couldn't download the requests", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const onError = (e: Error) => toast({ title: "Action failed", description: e.message, variant: "destructive" });
  const setStatus = useMutation({ mutationFn: async ({ taskId, status }: { taskId: string; status: string }) => (await apiRequest("PATCH", `/api/data-tasks/${taskId}`, { status })).json(), onSuccess: refresh, onError });
  const remind = useMutation({ mutationFn: async (taskId: string) => (await apiRequest("POST", `/api/data-tasks/${taskId}/remind`, {})).json(), onSuccess: () => { refresh(); toast({ title: "Reminder sent" }); }, onError });
  const copy = async (r: Row) => {
    try { await navigator.clipboard.writeText(r.link); setCopied(r.id); setTimeout(() => setCopied(null), 1500); } catch { toast({ title: "Copy this link", description: r.link }); }
  };
  const counts = rows.reduce((c, r) => ({ ...c, [r.status]: (c[r.status] ?? 0) + 1, overdue: c.overdue + (r.overdue ? 1 : 0) }), { overdue: 0 } as Record<string, number>);
  const usedTitles = new Set(rows.filter((r) => r.status !== "cancelled").map((r) => r.title));

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      {project && <InventoryStepper project={project} />}
      <div>
        <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>
        <div className="flex flex-wrap items-end justify-between gap-3 mt-2">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2"><ClipboardList className="h-6 w-6 text-primary" /> Data collection</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl">Ask the right person for each piece of data. They answer through a link with no account, and Headwaters emails reminders before and after the due date until they do.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {rows.length > 0 && <Button variant="outline" className="gap-1" onClick={downloadChecklist} disabled={downloadingPdf} data-testid="button-download-requests-pdf"><FileText className="h-4 w-4" /> {downloadingPdf ? "Preparing…" : "Download PDF"}</Button>}
            {canWrite && <Button className="gap-1" onClick={() => { setPreset(null); setOpen(true); }} data-testid="button-new-task"><Plus className="h-4 w-4" /> Request data</Button>}
          </div>
        </div>
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Stat label="Waiting" value={counts.open ?? 0} />
        <Stat label="Overdue" value={counts.overdue} tone={counts.overdue ? "text-red-700 dark:text-red-400" : ""} />
        <Stat label="Answered, to review" value={counts.submitted ?? 0} />
        <Stat label="Done" value={counts.done ?? 0} />
      </div>

      {canWrite && TEMPLATES.some((t) => !usedTitles.has(t.title)) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Common requests</CardTitle><CardDescription>Start from a template; you can edit it before sending.</CardDescription></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {TEMPLATES.filter((t) => !usedTitles.has(t.title)).map((t) => (
              <Button key={t.title} variant="outline" size="sm" className="h-8" onClick={() => { setPreset(t); setOpen(true); }}><Plus className="h-3 w-3 mr-1" />{t.title}</Button>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Requests</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {isLoading && <Skeleton className="h-16" />}
          {!isLoading && rows.length === 0 && <p className="text-sm text-muted-foreground">No requests yet.</p>}
          {rows.map((r) => (
            <div key={r.id} className={`rounded-md border p-3 space-y-2 ${r.overdue ? "border-red-300 dark:border-red-900" : ""}`} data-testid={`row-task-${r.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.title}</span>
                <Badge variant={r.overdue ? "destructive" : STATUS[r.status]?.variant ?? "secondary"}>{r.overdue ? "Overdue" : STATUS[r.status]?.label ?? r.status}</Badge>
                <span className="text-xs text-muted-foreground">{r.assigneeName || r.assigneeEmail || "Unassigned"}{r.dueDate ? ` · due ${date(r.dueDate)}` : ""}</span>
                <span className="ml-auto flex gap-1">
                  {r.status === "open" && <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => copy(r)}>{copied === r.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}Link</Button>}
                  {r.status === "open" && r.assigneeEmail && canWrite && <Button size="sm" variant="ghost" className="h-8 gap-1" disabled={remind.isPending} onClick={() => remind.mutate(r.id)}><BellRing className="h-3 w-3" />Remind</Button>}
                  {r.status === "submitted" && canWrite && <Button size="sm" className="h-8 gap-1" onClick={() => setStatus.mutate({ taskId: r.id, status: "done" })} data-testid={`button-done-${r.id}`}><Check className="h-3 w-3" />Mark done</Button>}
                  {r.status === "submitted" && canWrite && <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => setStatus.mutate({ taskId: r.id, status: "open" })} title="Ask again"><RotateCcw className="h-3 w-3" /></Button>}
                  {(r.status === "open" || r.status === "submitted") && canWrite && <Button size="sm" variant="ghost" className="h-8" onClick={() => setStatus.mutate({ taskId: r.id, status: "cancelled" })} aria-label="Cancel request"><X className="h-3 w-3" /></Button>}
                </span>
              </div>
              {r.status === "open" && r.assigneeEmail && (
                <p className="text-xs text-muted-foreground">{r.reminderCount} reminder{r.reminderCount === 1 ? "" : "s"} sent{r.nextReminderAt ? `; next ${date(r.nextReminderAt)}` : "; no more scheduled"}.</p>
              )}
              {r.response && (
                <div className="rounded bg-muted/40 p-2 text-sm space-y-1">
                  <p className="whitespace-pre-wrap">{r.response.note}</p>
                  <p className="text-xs text-muted-foreground flex flex-wrap gap-3">
                    {r.response.value != null && <span className="font-medium text-foreground">{r.response.value.toLocaleString()} {r.response.unit}</span>}
                    {r.response.link && <a href={r.response.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 underline">Document <ExternalLink className="h-3 w-3" /></a>}
                    {r.response.name && <span>from {r.response.name}</span>}
                    {r.response.submittedAt && <span>{date(r.response.submittedAt)}</span>}
                  </p>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <TaskDialog open={open} onOpenChange={setOpen} projectId={id} preset={preset} onDone={refresh} />
    </div>
  );
}

function Stat({ label, value, tone = "" }: { label: string; value: number; tone?: string }) {
  return <Card><CardContent className="py-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`text-2xl font-semibold tabular-nums ${tone}`}>{value}</p></CardContent></Card>;
}

function TaskDialog({ open, onOpenChange, projectId, preset, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string; preset: (typeof TEMPLATES)[number] | null; onDone: () => void }) {
  const { toast } = useToast();
  const initial = () => ({ title: preset?.title ?? "", details: preset?.details ?? "", scopeCategory: preset?.scopeCategory ?? "", assigneeName: "", assigneeEmail: "", dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10) });
  const [f, setF] = useState(initial);
  const [lastPreset, setLastPreset] = useState(preset);
  if (preset !== lastPreset) { setLastPreset(preset); setF(initial()); }
  const set = (k: keyof ReturnType<typeof initial>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/data-tasks`, f)).json() as Promise<Row & { emailed: boolean }>,
    onSuccess: async (row) => {
      onDone(); onOpenChange(false); setF(initial());
      let copied = false;
      if (!row.emailed) { try { await navigator.clipboard.writeText(row.link); copied = true; } catch { /* shown below */ } }
      toast({ title: row.emailed ? `Request emailed to ${row.assigneeName || row.assigneeEmail}` : "Request created", description: row.emailed ? "Reminders will follow until they answer." : copied ? "Link copied. Send it to the person who has the data." : row.link });
    },
    onError: (e: Error) => toast({ title: "Could not create request", description: e.message, variant: "destructive" }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Request data</DialogTitle><DialogDescription>With an email address, Headwaters sends the request now and reminds them 3 days before the due date, on the day, and every 3 days after (up to 6 reminders).</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>What do you need? *</Label><Input value={f.title} onChange={set("title")} data-testid="input-task-title" /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Details</Label><Textarea rows={2} value={f.details} onChange={set("details")} placeholder="Period, sites, format" /></div>
          <div className="space-y-1"><Label>Person</Label><Input value={f.assigneeName} onChange={set("assigneeName")} placeholder="Name" /></div>
          <div className="space-y-1"><Label>Their email</Label><Input type="email" value={f.assigneeEmail} onChange={set("assigneeEmail")} placeholder="For the request and reminders" data-testid="input-task-email" /></div>
          <div className="space-y-1"><Label>Due date</Label><Input type="date" value={f.dueDate} onChange={set("dueDate")} /></div>
          <div className="space-y-1">
            <Label>Category</Label>
            <Select value={f.scopeCategory || "none"} onValueChange={(v) => setF({ ...f, scopeCategory: v === "none" ? "" : v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not specific</SelectItem>
                {allCategories.map((c) => <SelectItem key={c.key} value={c.key}>Scope {c.scope}: {c.label.replace(/^Cat \d+: /, "")}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!f.title.trim() || create.isPending} onClick={() => create.mutate()} data-testid="button-create-task">{create.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{f.assigneeEmail ? "Send request" : "Create link"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
