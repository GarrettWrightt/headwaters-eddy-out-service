import { useQuery, useQueries, useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { AlertTriangle, CheckCircle2, ChevronRight, Info, Layers, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { AppliedFactorDetails } from "@/components/applied-factor-details";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import { scopeCategories } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import type { FactorRequestState } from "@shared/applied-factor";
import { buildValidationFindings, type FindingGroup, type ValidationFinding } from "@/lib/validation-findings";
import { InventoryProjectNav, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState } from "@/lib/inventory-workflow";

// Plain-language grouping. The underlying checks are unchanged; only how we
// talk about them is simpler.
const GROUP_META: Record<FindingGroup, { title: string; help: string; Icon: typeof ShieldAlert; color: string }> = {
  error: { title: "Fix before reporting", help: "We checked the saved math and your evidence. Correct these first.", Icon: ShieldAlert, color: "text-red-700 dark:text-red-400" },
  review: { title: "Worth a look", help: "Questions to check, not proof the record is wrong.", Icon: AlertTriangle, color: "text-amber-700 dark:text-amber-400" },
  coverage: { title: "Coverage notes", help: "About your inventory boundary, separate from calculation accuracy.", Icon: Layers, color: "text-muted-foreground" },
  info: { title: "Good to know", help: "Estimates and evidence worth keeping in view.", Icon: Info, color: "text-blue-700 dark:text-blue-400" },
};

// Confirming checks an item off this list. The confirmed set is kept in the
// browser under the same per-project key the project page uses, so a confirm on
// either screen clears the item on both. It is a review aid, not a formal sign-off.
const confirmedStorageKey = (projectId: string) => `hw.confirmedActions.${projectId}`;
function readConfirmedSet(projectId: string): Set<string> {
  try { const raw = localStorage.getItem(confirmedStorageKey(projectId)); return new Set(raw ? (JSON.parse(raw) as string[]) : []); }
  catch { return new Set<string>(); }
}
function writeConfirmedSet(projectId: string, set: Set<string>) {
  try { localStorage.setItem(confirmedStorageKey(projectId), JSON.stringify([...set])); } catch { /* ignore */ }
}

// A direct-entry holds a pre-calculated total with no quantity-based factor, so
// its quantity and unit are not editable here (the server rejects that).
function isDirectEntry(e: EmissionEntry): boolean {
  if (e.factorSnapshot) return e.factorSnapshot.kind === "direct";
  return (e.calculationMethod || "").startsWith("Direct entry");
}

// Show real emissions figures so people see their actual data, not just a name.
const asTonnes = (kg: number | null | undefined) => {
  const t = (kg ?? 0) / 1000;
  return `${t.toLocaleString(undefined, { maximumFractionDigits: t >= 100 ? 0 : t >= 1 ? 1 : 2 })} t`;
};
const asQuantity = (n: number | null | undefined) =>
  n == null ? "—" : Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
function categoryLabel(scope: number, key: string | null | undefined): string {
  if (!key) return "";
  const list = (scopeCategories as unknown as Record<number, readonly { key: string; label: string }[]>)[scope] ?? [];
  return list.find((c) => c.key === key)?.label ?? key;
}

/**
 * Edit the fields that drive the failing checks — description, activity quantity
 * and unit — straight from the inspect dialog. Saving recalculates the entry's
 * total from its saved factor on the server, so the checks re-run and the
 * finding updates or clears. Factors are never swapped here.
 */
function EntryFixForm({ entry, locked, canEdit, onSaved }: { entry: EmissionEntry; locked: boolean; canEdit: boolean; onSaved: () => void }) {
  const { toast } = useToast();
  const direct = isDirectEntry(entry);
  const [description, setDescription] = useState(entry.description ?? "");
  const [quantity, setQuantity] = useState(entry.activityData == null ? "" : String(entry.activityData));
  const [unit, setUnit] = useState(entry.activityUnit ?? "");

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {};
      const nextDesc = description.trim();
      if (nextDesc && nextDesc !== (entry.description ?? "").trim()) body.description = nextDesc;
      if (!direct) {
        const q = Number(quantity);
        if (quantity.trim() === "" || !Number.isFinite(q)) throw new Error("Enter a numeric quantity.");
        if (q !== Number(entry.activityData)) body.activityData = q;
        const nextUnit = unit.trim();
        if (!nextUnit) throw new Error("Enter a unit of measure.");
        if (nextUnit !== (entry.activityUnit ?? "").trim()) body.activityUnit = nextUnit;
      }
      if (Object.keys(body).length === 0) throw new Error("Change a value before saving.");
      return (await apiRequest("PATCH", `/api/emission-entries/${entry.id}`, body)).json();
    },
    onSuccess: () => {
      // Re-run the checks: the entry list and this project's verification report
      // both drive the findings on this page; totals feed the project list.
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", entry.projectId, "verification"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      toast({ title: "Entry updated", description: "The checks re-ran with your change." });
      onSaved();
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  if (!canEdit) {
    return <p className="text-sm text-muted-foreground" data-testid="fix-entry-readonly">
      {locked ? "This inventory is signed off and locked. Reopen it to fix entries." : "You have read-only access, so entries cannot be edited here."}
    </p>;
  }

  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3" data-testid="fix-entry-form">
      <p className="text-sm font-medium">Fix this entry</p>
      <div className="space-y-1">
        <Label htmlFor="fix-entry-description" className="text-xs">Activity description</Label>
        <Input id="fix-entry-description" data-testid="fix-entry-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Natural gas — head office, Q1" />
      </div>
      {!direct ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="fix-entry-quantity" className="text-xs">Activity quantity</Label>
            <Input id="fix-entry-quantity" data-testid="fix-entry-quantity" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 1250" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="fix-entry-unit" className="text-xs">Unit</Label>
            <Input id="fix-entry-unit" data-testid="fix-entry-unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. kWh" />
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This record holds a directly entered total, so its quantity and unit are not edited here. Fix the description, or open it in its project to revise the total.</p>
      )}
      <p className="text-xs text-muted-foreground">Saving recalculates the total from the saved factor and re-runs the checks. The factor itself is not changed.</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending} data-testid="button-save-entry-fix">
          {save.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Save and re-check
        </Button>
      </div>
    </div>
  );
}

export default function DataValidation() {
  const { user, canWrite } = useAuth();
  const search = useSearch();
  const [selectedProject, setSelectedProject] = useState(() => new URLSearchParams(window.location.search).get("project") || "all");
  const [inspectedEntryId, setInspectedEntryId] = useState<string | null>(null);
  const [showAllEntries, setShowAllEntries] = useState(true);
  const [showConfirmed, setShowConfirmed] = useState(false);
  const [, setConfirmTick] = useState(0); // bumps to re-render after a confirm toggle
  const projectsQuery = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const entriesQuery = useQuery<EmissionEntry[]>({ queryKey: ["/api/emission-entries"] });
  const factorsQuery = useQuery<EmissionFactor[]>({ queryKey: ["/api/emission-factors"] });
  const projects = projectsQuery.data || [];
  const entries = entriesQuery.data || [];
  const visibleProjects = useMemo(() => selectedProject === "all" ? projects : projects.filter(p => p.id === selectedProject), [projects, selectedProject]);
  const visibleEntries = useMemo(() => entries.filter(e => visibleProjects.some(p => p.id === e.projectId)), [entries, visibleProjects]);
  const checkProjects = visibleProjects.filter(p => visibleEntries.some(e => e.projectId === p.id));
  // Use the server's checks, which also account for attached evidence documents.
  const checkQueries = useQueries({ queries: checkProjects.map(p => ({
    queryKey: ["/api/projects", p.id, "verification"],
    staleTime: 0,
  })) });
  const reports = new Map<string, ProjectVerificationReport>();
  checkQueries.forEach((q, i) => { if (q.data) reports.set(checkProjects[i].id, q.data as ProjectVerificationReport); });
  const factorState: FactorRequestState = factorsQuery.isFetching || factorsQuery.isPending ? "loading" : factorsQuery.isError ? "error" : "success";
  const loading = projectsQuery.isPending || entriesQuery.isPending;
  const failed = projectsQuery.isError || entriesQuery.isError;
  const pendingChecks = checkQueries.some(q => q.isPending || q.isFetching);
  const failedChecks = checkQueries.some(q => q.isError);
  const checksIncomplete = pendingChecks || failedChecks || factorState !== "success";
  const findings = buildValidationFindings({ projects: visibleProjects, entries: visibleEntries, factors: factorsQuery.data, factorState, reports });
  const isConfirmed = (f: ValidationFinding) => readConfirmedSet(f.projectId).has(f.id);
  const setConfirmed = (f: ValidationFinding, on: boolean) => {
    const set = readConfirmedSet(f.projectId);
    if (on) set.add(f.id); else set.delete(f.id);
    writeConfirmedSet(f.projectId, set);
    setConfirmTick(t => t + 1);
  };
  const openFindings = findings.filter(f => !isConfirmed(f));
  const confirmedFindings = findings.filter(f => isConfirmed(f));
  // Fold each open finding onto the entry it concerns, so the data table can show
  // the status inline instead of making people cross-reference two lists.
  const flaggedEntry = new Map<string, ValidationFinding>();
  for (const f of openFindings) if (f.group === "error" || f.group === "review") for (const eid of f.entryIds) if (!flaggedEntry.has(eid)) flaggedEntry.set(eid, f);
  const dataTotalKg = visibleEntries.reduce((s, e) => s + (e.totalCo2e ?? 0), 0);
  const flaggedCount = visibleEntries.filter(e => flaggedEntry.has(e.id)).length;
  const counts = (group: FindingGroup) => openFindings.filter(f => f.group === group).length;
  const errorCount = counts("error");
  const reviewCount = counts("review");
  const otherCount = counts("coverage") + counts("info");
  let entriesTotal = 0, entriesPassed = 0;
  reports.forEach(r => { entriesTotal += r.summary.total; entriesPassed += r.summary.verified; });
  const inspectedEntry = visibleEntries.find(e => e.id === inspectedEntryId);
  useEffect(() => {
    const params = new URLSearchParams(search);
    setSelectedProject(params.get("project") || "all");
    setInspectedEntryId(params.get("entry"));
  }, [search]);
  const selectionState = projectSelectionState(selectedProject, projectsQuery.data, projectsQuery.isError ? "error" : projectsQuery.isPending ? "loading" : "success", true);
  const retryChecks = () => { checkQueries.forEach(q => void q.refetch()); };
  const refresh = () => {
    void projectsQuery.refetch(); void entriesQuery.refetch(); void factorsQuery.refetch(); retryChecks();
  };

  const renderFinding = (finding: ValidationFinding) => {
    const meta = GROUP_META[finding.group];
    const project = projects.find(p => p.id === finding.projectId);
    return <div key={finding.id} id={`finding-${finding.id}`} data-testid={`finding-${finding.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-card-border bg-card px-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <meta.Icon className={`h-4 w-4 shrink-0 ${meta.color}`} />
        <span className="min-w-0 truncate text-sm font-medium">{finding.title}</span>
        {selectedProject === "all" && project && <Badge variant="outline" className="shrink-0">{project.name}</Badge>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {finding.entryIds[0]
          ? <button type="button" className="text-sm underline underline-offset-4" onClick={() => setInspectedEntryId(finding.entryIds[0])} data-testid={`inspect-finding-${finding.entryIds[0]}`}>{finding.group === "error" ? "Open & fix" : "Inspect"}</button>
          : <Link className="text-sm underline underline-offset-4" href={`/projects/${finding.projectId}`} data-testid={`inspect-finding-${finding.id}`}>Inspect</Link>}
        <Button size="sm" onClick={() => setConfirmed(finding, true)} data-testid={`confirm-finding-${finding.id}`}><CheckCircle2 className="mr-1 h-4 w-4" />Confirm</Button>
      </div>
    </div>;
  };

  const renderConfirmedFinding = (finding: ValidationFinding) => {
    const project = projects.find(p => p.id === finding.projectId);
    return <div key={finding.id} data-testid={`confirmed-finding-${finding.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-card-border bg-card/60 px-4 py-3">
      <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate text-sm line-through">{finding.title}</span>
        {selectedProject === "all" && project && <Badge variant="outline" className="shrink-0">{project.name}</Badge>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {finding.entryIds[0]
          ? <button type="button" className="text-sm underline underline-offset-4" onClick={() => setInspectedEntryId(finding.entryIds[0])}>Inspect</button>
          : <Link className="text-sm underline underline-offset-4" href={`/projects/${finding.projectId}`}>Inspect</Link>}
        <Button size="sm" variant="ghost" onClick={() => setConfirmed(finding, false)} data-testid={`reopen-finding-${finding.id}`}>Reopen</Button>
      </div>
    </div>;
  };

  const renderGroup = (groupKey: FindingGroup) => {
    const items = openFindings.filter(f => f.group === groupKey);
    if (!items.length) return null;
    const meta = GROUP_META[groupKey];
    return <section className="space-y-3" data-testid={`finding-group-${groupKey}`}>
      <div className="flex items-baseline gap-2">
        <h2 className={`font-serif text-lg font-medium ${meta.color}`}>{meta.title}</h2>
        <span className="text-sm text-muted-foreground">{items.length}</span>
      </div>
      <p className="text-sm text-muted-foreground">{meta.help}</p>
      <div className="space-y-3">{items.map(renderFinding)}</div>
    </section>;
  };

  if (["loading", "error", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={selectionState as "loading" | "error" | "unavailable"} retry={() => void projectsQuery.refetch()} /></div>;

  // The headline status: fix first, then review, otherwise all clear.
  const status = checksIncomplete ? "pending" : errorCount > 0 ? "fix" : reviewCount > 0 ? "review" : "clear";
  const statusStyles = {
    pending: { Icon: Loader2, color: "text-muted-foreground", ring: "border-border", title: "Checking your data…", sub: "Counts are provisional until the automated checks finish." },
    fix: { Icon: ShieldAlert, color: "text-red-700 dark:text-red-400", ring: "border-red-300/70 dark:border-red-900/60", title: `${errorCount} ${errorCount === 1 ? "thing" : "things"} to fix`, sub: "Correct these before you report. We checked each entry's math against its saved factor and source." },
    review: { Icon: AlertTriangle, color: "text-amber-700 dark:text-amber-400", ring: "border-amber-300/70 dark:border-amber-900/60", title: `${reviewCount} ${reviewCount === 1 ? "thing" : "things"} to check`, sub: "Nothing looks broken. A quick look clears these open questions." },
    clear: { Icon: CheckCircle2, color: "text-green-700 dark:text-green-400", ring: "border-green-300/70 dark:border-green-900/60", title: "Your data looks good", sub: "No errors or open questions right now. Review the notes below when you have a moment." },
  }[status];

  return <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="font-serif text-3xl font-medium tracking-tight" data-testid="text-validation-title">Data check</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">We re-run the math on every entry and flag anything worth a second look. What needs attention is at the top; all your data, with its figures and a pass/flag status, is listed below. These automated checks support your review — they are not a formal sign-off.</p>
      </div>
      <Button variant="outline" size="sm" onClick={refresh} disabled={loading} data-testid="refresh-validation"><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>

    {selectedProject !== "all" && visibleProjects[0] && <InventoryProjectNav project={visibleProjects[0]} />}

    <div className="flex flex-wrap items-center gap-3">
      <Select value={selectedProject} onValueChange={value => { setSelectedProject(value); setInspectedEntryId(null); }}>
        <SelectTrigger className="w-full max-w-xs" data-testid="select-validation-project" aria-label="Filter by project"><SelectValue placeholder="All projects" /></SelectTrigger>
        <SelectContent><SelectItem value="all">All projects</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
      </Select>
      <Badge variant="outline"><span data-testid="text-total-entries-checked">{visibleEntries.length}</span>&nbsp;entries in view</Badge>
    </div>

    {loading ? <div role="status" aria-label="Loading inventory"><Skeleton className="h-24 w-full" /><p className="mt-2 text-sm text-muted-foreground">Loading your projects and entries.</p></div>
      : failed ? <Card><CardContent className="space-y-2 p-5" role="alert"><h2 className="font-medium">We could not load your inventory</h2><p className="text-sm text-muted-foreground">No all-clear can be shown until it loads. Try again.</p><Button onClick={refresh}>Retry</Button></CardContent></Card>
      : !visibleEntries.length && !findings.length ? <Card data-testid="validation-empty"><CardContent className="space-y-3 p-6">
        <Info className="h-6 w-6 text-primary" /><h2 className="font-serif text-xl font-medium">Nothing to check yet</h2>
        <p className="text-sm text-muted-foreground">{visibleProjects.length ? "This view has no entries yet. An unfinished inventory is not a failed check. Add some data and your checks will appear here." : "No project is selected or available. Choose a project or create one to get started."}</p>
        <Link href={visibleProjects.length === 1 ? `/projects/${visibleProjects[0].id}` : "/projects"}><Button>Open projects</Button></Link>
      </CardContent></Card>
      : <>
        {/* Headline status */}
        <Card className={`border ${statusStyles.ring}`} data-testid="validation-status">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-start gap-3">
              <statusStyles.Icon className={`mt-0.5 h-6 w-6 shrink-0 ${statusStyles.color} ${status === "pending" ? "animate-spin" : ""}`} />
              <div>
                <p className={`font-serif text-xl font-medium ${statusStyles.color}`} data-testid="text-validation-status">{statusStyles.title}</p>
                <p className="mt-1 max-w-xl text-sm text-muted-foreground">{statusStyles.sub}</p>
              </div>
            </div>
            {!checksIncomplete && entriesTotal > 0 && (
              <div className="text-right">
                <p className="text-2xl font-semibold tabular-nums" data-testid="text-entries-passed">{entriesPassed}<span className="text-base text-muted-foreground">/{entriesTotal}</span></p>
                <p className="text-xs text-muted-foreground">entries passed every check</p>
              </div>
            )}
          </CardContent>
        </Card>

        {factorState === "error" && <div role="alert" className="space-y-2 rounded-md border p-3 text-sm"><p>We could not load factor details. This does not mean factors are missing, and saved calculations can still be inspected.</p><Button variant="outline" size="sm" onClick={() => void factorsQuery.refetch()}>Retry factor lookup</Button></div>}
        {failedChecks && <div role="alert" className="space-y-2 rounded-md border p-3 text-sm"><p>Some checks could not finish, so an all-clear is not available yet.</p><Button variant="outline" size="sm" onClick={retryChecks}>Retry checks</Button></div>}

        {/* Action lists: fix first, then review. */}
        {renderGroup("error")}
        {renderGroup("review")}

        {/* Confirmed items, checked off and kept out of the way. */}
        {confirmedFindings.length > 0 && <details className="rounded-lg border border-card-border bg-card/50" data-testid="confirmed-findings" open={showConfirmed} onToggle={e => setShowConfirmed((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Confirmed <span className="text-muted-foreground">({confirmedFindings.length})</span></summary>
          <div className="space-y-2 border-t border-card-border p-3">{confirmedFindings.map(renderConfirmedFinding)}</div>
        </details>}

        {/* Everything else, tucked away. */}
        {otherCount > 0 && <details className="rounded-lg border border-card-border bg-card/50" data-testid="finding-group-other">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Other notes <span className="text-muted-foreground">({otherCount})</span></summary>
          <div className="space-y-6 border-t border-card-border p-4">
            {renderGroup("coverage")}
            {renderGroup("info")}
          </div>
        </details>}

        {/* All the data, shown in full with each entry's figures and its check
            status folded in, so there is one place to see everything. */}
        {visibleEntries.length > 0 && (
          <div className="rounded-lg border border-card-border" data-testid="validation-entry-list">
            <button type="button" className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left" aria-expanded={showAllEntries} onClick={() => setShowAllEntries(v => !v)}>
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="font-serif text-lg font-medium">All your data</span>
                <span className="text-sm text-muted-foreground">{visibleEntries.length} {visibleEntries.length === 1 ? "entry" : "entries"} · {asTonnes(dataTotalKg)} total{flaggedCount > 0 ? ` · ${flaggedCount} flagged` : " · all passing"}</span>
              </span>
              <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${showAllEntries ? "rotate-90" : ""}`} />
            </button>
            {showAllEntries && <div className="border-t border-card-border">
              {/* Column headers for wide screens; each row stays readable on phones. */}
              <div className="hidden grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-3 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
                <span>Activity</span><span className="text-right">Amount</span><span className="text-right">Emissions</span><span className="text-right">Status</span>
              </div>
              <div className="divide-y divide-card-border">
                {visibleEntries.map(entry => {
                  const flag = flaggedEntry.get(entry.id);
                  const cat = categoryLabel(entry.scope, entry.scopeCategory);
                  return (
                    <div key={entry.id} className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-center sm:gap-3" data-testid={`data-row-${entry.id}`}>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{entry.description || "Unnamed entry"}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {selectedProject === "all" && `${projects.find(p => p.id === entry.projectId)?.name ?? ""} · `}Scope {entry.scope}{cat ? ` · ${cat}` : ""} · {entry.dataQuality || "quality not recorded"}
                        </p>
                      </div>
                      <div className="text-sm tabular-nums sm:text-right">
                        <span className="text-muted-foreground sm:hidden">Amount: </span>{asQuantity(entry.activityData)} {entry.activityUnit || ""}
                      </div>
                      <div className="text-sm font-medium tabular-nums sm:text-right">
                        <span className="font-normal text-muted-foreground sm:hidden">Emissions: </span>{asTonnes(entry.totalCo2e)}
                      </div>
                      <div className="flex items-center gap-2 sm:justify-end">
                        {flag
                          ? <button type="button" onClick={() => setInspectedEntryId(entry.id)} data-testid={`data-row-flag-${entry.id}`} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${flag.group === "error" ? "border-red-300 text-red-700 dark:border-red-900 dark:text-red-400" : "border-amber-300 text-amber-700 dark:border-amber-900 dark:text-amber-400"}`}>
                              {flag.group === "error" ? <ShieldAlert className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}{flag.group === "error" ? "Fix" : "Check"}
                            </button>
                          : <span className="inline-flex items-center gap-1 rounded-full border border-green-300 px-2 py-0.5 text-xs font-medium text-green-700 dark:border-green-900 dark:text-green-400"><CheckCircle2 className="h-3 w-3" />Passed</span>}
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setInspectedEntryId(entry.id)} data-testid={`inspect-factor-${entry.id}`}>View</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>}
          </div>
        )}
      </>}

    <Dialog open={!!inspectedEntry} onOpenChange={open => { if (!open) setInspectedEntryId(null); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader><DialogTitle>{inspectedEntry?.description || "Saved entry"}</DialogTitle><DialogDescription>Fix the entry's data here and the checks re-run on save. The calculation details below are read-only; the saved factor is never swapped.</DialogDescription></DialogHeader>
        {inspectedEntry && <div className="space-y-4">
          <EntryFixForm key={inspectedEntry.id} entry={inspectedEntry} locked={!!projects.find(p => p.id === inspectedEntry.projectId)?.lockedAt} canEdit={canWrite && !projects.find(p => p.id === inspectedEntry.projectId)?.lockedAt} onSaved={() => setInspectedEntryId(null)} />
          <AppliedFactorDetails entry={inspectedEntry} factor={factorsQuery.data?.find(f => f.id === inspectedEntry.emissionFactorId)} factorState={factorState} />
          <Link href={`/projects/${inspectedEntry.projectId}?entry=${encodeURIComponent(inspectedEntry.id)}`}><Button variant="outline">Open this entry in its project</Button></Link>
        </div>}
      </DialogContent>
    </Dialog>
  </div>;
}
