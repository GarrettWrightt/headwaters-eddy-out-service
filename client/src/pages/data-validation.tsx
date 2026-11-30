import { useQuery, useQueries } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { AlertTriangle, ArrowRight, CheckCircle2, Info, Layers, RefreshCw, ShieldAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { AppliedFactorDetails } from "@/components/applied-factor-details";
import { useAuth } from "@/hooks/use-auth";
import type { Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import type { FactorRequestState } from "@shared/applied-factor";
import { buildValidationFindings, type FindingGroup, type ValidationFinding } from "@/lib/validation-findings";
import { InventoryProjectNav, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState } from "@/lib/inventory-workflow";

const groups = [
  { key: "error", title: "Calculation / data errors", help: "Recorded inconsistencies to correct after checking the original source.", Icon: ShieldAlert, color: "text-red-700 dark:text-red-400", testId: "text-critical-count" },
  { key: "review", title: "Needs review", help: "Questions to investigate, not proof that the record is wrong.", Icon: AlertTriangle, color: "text-amber-700 dark:text-amber-400", testId: "text-warning-count" },
  { key: "coverage", title: "Coverage notes", help: "Inventory boundary and setup, separate from calculation accuracy.", Icon: Layers, color: "text-muted-foreground", testId: "text-coverage-count" },
  { key: "info", title: "Information", help: "Estimates, evidence and human sign-off context.", Icon: Info, color: "text-blue-700 dark:text-blue-400", testId: "text-info-count" },
] as const;

export default function DataValidation() {
  const { user } = useAuth();
  const search = useSearch();
  const [selectedProject, setSelectedProject] = useState(() => new URLSearchParams(window.location.search).get("project") || "all");
  const [inspectedEntryId, setInspectedEntryId] = useState<string | null>(null);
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
  const counts = (group: FindingGroup) => findings.filter(f => f.group === group).length;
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
    const definition = groups.find(g => g.key === finding.group)!;
    const project = projects.find(p => p.id === finding.projectId);
    return <Card key={finding.id} id={`finding-${finding.id}`} data-testid={`finding-${finding.id}`}>
      <CardContent className="flex min-w-0 items-start gap-3 p-4">
        <definition.Icon className={`mt-0.5 h-4 w-4 shrink-0 ${definition.color}`} />
        <div className="min-w-0 flex-1 space-y-2 break-words">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-medium">{finding.title}</h3><Badge variant="outline">{project?.name}</Badge></div>
          <p className="text-xs text-muted-foreground">{finding.reason}</p>
          <p className="text-xs"><strong>{finding.group === "error" ? "Action needed after source review:" : finding.group === "review" ? "Suggested review:" : "Next step if applicable:"}</strong> {finding.action}</p>
          <div className="flex flex-wrap gap-2">
            {finding.entryIds.slice(0, 3).map((entryId, i) => <Button key={entryId} variant="outline" size="sm" onClick={() => setInspectedEntryId(entryId)} data-testid={`inspect-finding-${entryId}`}>
              Inspect {finding.entryIds.length > 1 ? `entry ${i + 1}` : "entry"}
            </Button>)}
            <Link href={`/projects/${finding.projectId}${finding.entryIds[0] ? `?entry=${encodeURIComponent(finding.entryIds[0])}` : ""}`}>
              <Button variant="ghost" size="sm">Open project <ArrowRight className="ml-1 h-3 w-3" /></Button>
            </Link>
          </div>
          {finding.entryIds.length > 3 && <p className="text-xs text-muted-foreground">All {finding.entryIds.length} affected entries are available in the entry list below.</p>}
        </div>
      </CardContent>
    </Card>;
  };
  if (["loading", "error", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={selectionState as "loading" | "error" | "unavailable"} retry={() => void projectsQuery.refetch()} /></div>;
  return <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-3xl font-bold tracking-tight" data-testid="text-validation-title">Data Validation & Quality</h1>
        <p className="mt-1 text-sm text-muted-foreground">Understand the saved calculations, then distinguish errors from review questions and inventory coverage.</p></div>
      <Button variant="outline" size="sm" onClick={refresh} disabled={loading} data-testid="refresh-validation"><RefreshCw className="mr-2 h-4 w-4" />Refresh checks</Button>
    </div>
    <p className="text-sm text-muted-foreground">{user?.userType === "business" ? "Review your company's project data." : "Review one client project or your portfolio."} Automated checks do not provide human sign-off, formal assurance, or proof of a complete inventory.</p>
    {selectedProject !== "all" && visibleProjects[0] && <InventoryProjectNav project={visibleProjects[0]} />}
    <div className="flex flex-wrap items-center gap-3">
      <Select value={selectedProject} onValueChange={value => { setSelectedProject(value); setInspectedEntryId(null); }}>
        <SelectTrigger className="w-full max-w-sm" data-testid="select-validation-project" aria-label="Filter validation by project"><SelectValue placeholder="All projects" /></SelectTrigger>
        <SelectContent><SelectItem value="all">All projects</SelectItem>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
      </Select>
      <Badge variant="outline"><span data-testid="text-total-entries-checked">{visibleEntries.length}</span>&nbsp;entries in this view</Badge>
    </div>
    {loading ? <div role="status" aria-label="Loading inventory"><Skeleton className="h-24 w-full" /><p className="mt-2 text-sm text-muted-foreground">Loading projects and entries before assessing data.</p></div>
      : failed ? <Card><CardContent className="space-y-2 p-5" role="alert"><h2 className="font-medium">Inventory could not be loaded</h2><p className="text-sm text-muted-foreground">No all-clear result can be given. Retry loading your projects and entries.</p><Button onClick={refresh}>Retry loading inventory</Button></CardContent></Card>
      : !visibleEntries.length && !findings.length ? <Card data-testid="validation-empty"><CardContent className="space-y-3 p-6">
        <Info className="h-6 w-6 text-primary" /><h2 className="text-lg font-medium">Start with your first entry</h2>
        <p className="text-sm text-muted-foreground">{visibleProjects.length ? "There are no entries in this view yet. An unfinished inventory is not a failed calculation." : "No project is selected or available in this view. Choose an existing project or create one to get started."} Once you add data, you can inspect its source and applied factor here.</p>
        <Link href={visibleProjects.length === 1 ? `/projects/${visibleProjects[0].id}` : "/projects"}><Button>Open projects</Button></Link>
      </CardContent></Card>
      : <>
        {factorState === "loading" && <p role="status" className="rounded-md border p-3 text-sm">Loading linked factor details. Saved calculation records remain available; no missing-factor finding is inferred from this request.</p>}
        {factorState === "error" && <div role="alert" className="space-y-2 rounded-md border p-3 text-sm"><p>Factor details could not be loaded. This does not mean factors are missing. Saved calculations can still be inspected.</p><Button variant="outline" size="sm" onClick={() => void factorsQuery.refetch()}>Retry factor lookup</Button></div>}
        {pendingChecks && <p role="status" className="text-sm text-muted-foreground">Automated checks are running. Counts are provisional until they finish.</p>}
        {failedChecks && <div role="alert" className="space-y-2 rounded-md border p-3 text-sm"><p>Some project checks could not be completed. Data and saved factors remain visible, but an all-clear result is not available.</p><Button variant="outline" size="sm" onClick={retryChecks}>Retry project checks</Button></div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map(({ key, title, help, Icon, color, testId }) => <Card key={key}><CardContent className="space-y-1 p-4">
            <div className={`flex items-center gap-2 ${key === "error" && !counts(key) && !checksIncomplete ? "text-primary" : color}`}>{key === "error" && !counts(key) && !checksIncomplete ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}<span className="text-2xl font-semibold" data-testid={testId}>{key === "error" && checksIncomplete ? "—" : counts(key)}</span></div>
            <p className="text-sm font-medium">{title}</p><p className="text-xs text-muted-foreground">{help}</p>
          </CardContent></Card>)}
        </div>
        {!!visibleEntries.length && !counts("error") && !checksIncomplete && <div className="flex items-start gap-2 rounded-md border p-3 text-sm" data-testid="validation-no-errors"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>No calculation or required-data errors were found in the completed checks. Review any questions, coverage notes and assumptions below; this is not formal verification or audit readiness.</p></div>}
        {groups.map(group => {
          const items = findings.filter(f => f.group === group.key);
          if (!items.length) return null;
          return <details key={group.key} open={group.key === "error" || group.key === "review"} className="space-y-3 rounded-md border p-3" data-testid={`finding-group-${group.key}`}>
            <summary className={`cursor-pointer text-sm font-semibold ${group.color}`}>{group.title} · {items.length}</summary>
            <p className="text-xs text-muted-foreground">{group.help}</p>{items.map(renderFinding)}
          </details>;
        })}
        <section className="space-y-3" data-testid="validation-entry-list">
          <h2 className="text-lg font-semibold">Inspect saved entries and applied factors</h2>
          <p className="text-sm text-muted-foreground">Every entry is available here, including those without findings. The original saved factor is shown when recorded; no recommended replacement is applied.</p>
          {visibleEntries.map(entry => <Card key={entry.id}><CardContent className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1 break-words"><p className="text-sm font-medium">{entry.description || "Unnamed entry"}</p><p className="text-xs text-muted-foreground">{projects.find(p => p.id === entry.projectId)?.name} · Scope {entry.scope} · {entry.dataQuality || "quality not recorded"}</p></div>
            <Button variant="outline" size="sm" onClick={() => setInspectedEntryId(entry.id)} data-testid={`inspect-factor-${entry.id}`}>View factor and calculation</Button>
          </CardContent></Card>)}
        </section>
      </>}
    <Dialog open={!!inspectedEntry} onOpenChange={open => { if (!open) setInspectedEntryId(null); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader><DialogTitle>{inspectedEntry?.description || "Saved entry"}</DialogTitle><DialogDescription>Read-only calculation details. No factor or emissions total is changed here.</DialogDescription></DialogHeader>
        {inspectedEntry && <><AppliedFactorDetails entry={inspectedEntry} factor={factorsQuery.data?.find(f => f.id === inspectedEntry.emissionFactorId)} factorState={factorState} />
          <Link href={`/projects/${inspectedEntry.projectId}?entry=${encodeURIComponent(inspectedEntry.id)}`}><Button variant="outline">Open this entry in its project</Button></Link></>}
      </DialogContent>
    </Dialog>
  </div>;
}
