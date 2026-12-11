import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "wouter";
import { ArrowLeft, CheckCircle2, ListChecks, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { scopeCategories, type Project } from "@shared/schema";
import { boundaryStatuses, type BoundaryDecision } from "@shared/inventory-boundary";
import { InventoryStepper, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState } from "@/lib/inventory-workflow";
import { industryLabels, parseScreeningReason, relevanceCriteria, screeningDecision, type CategoryScreen, type Criterion, type Industry } from "@shared/scope3-screening";

type Row = CategoryScreen & { decision: BoundaryDecision | null };
interface Screening { industry: Industry; industryLabel: string; clientIndustry: string | null; locked: boolean; categories: Row[] }

const LIKELY: Record<string, { label: string; className: string }> = {
  likely: { label: "Likely relevant", className: "bg-primary/15 text-primary border-primary/30" },
  possible: { label: "Check", className: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800" },
  unlikely: { label: "Unlikely", className: "bg-muted text-muted-foreground" },
};
const label = (key: string) => scopeCategories[3].find((c) => c.key === key)?.label ?? key;

function CategoryCard({ row, projectId, editable, isNext }: { row: Row; projectId: string; editable: boolean; isNext: boolean }) {
  const { toast } = useToast();
  // Recover exactly what was saved (criteria, method, note) so reopening a card never
  // loses a non-default method or note, and never re-ticks a criterion by accident.
  const saved = parseScreeningReason(row.decision?.reason);
  const [criteria, setCriteria] = useState<Criterion[]>(() => saved.criteria);
  const [method, setMethod] = useState<string>(() => (saved.method && row.methods.includes(saved.method) ? saved.method : row.methods[0]));
  const [note, setNote] = useState(() => saved.note);
  const [exclude, setExclude] = useState(row.decision?.status === "excluded");
  // Only the next unscreened category opens by itself; the rest stay one line until clicked.
  const [open, setOpen] = useState(isNext);
  useEffect(() => { setOpen(isNext); }, [row.decision?.updatedAt, isNext]);

  const save = useMutation({
    mutationFn: async () => {
      const d = screeningDecision(criteria, method, note, exclude);
      return (await apiRequest("PATCH", `/api/projects/${projectId}/boundary`, { target: `category:3:${row.key}`, status: d.status, reason: d.reason })).json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`/api/projects/${projectId}/scope3-screening`) });
      for (const k of [["/api/projects", projectId], ["/api/projects", projectId, "disclosures"]]) queryClient.invalidateQueries({ queryKey: k });
      toast({ title: `${label(row.key)} screened` });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const toggle = (c: Criterion) => setCriteria((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));
  const preview = screeningDecision(criteria, method, note, exclude);

  return (
    <Card className={row.decision ? "border-primary/30" : ""} data-testid={`card-screen-${row.key}`}>
      <CardContent className="py-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {row.decision && <CheckCircle2 className="h-4 w-4 text-primary" />}
          <span className="font-medium">{label(row.key)}</span>
          <Badge variant="outline" className={LIKELY[row.likelihood].className}>{LIKELY[row.likelihood].label}</Badge>
          {row.recordedT > 0 && <span className="text-xs text-muted-foreground">{row.recordedT.toLocaleString(undefined, { maximumFractionDigits: 1 })} t recorded ({Math.round(row.shareOfScope3 * 100)}% of Scope 3)</span>}
          {!open && (
            <span className="ml-auto flex items-center gap-2">
              {row.decision && <Badge variant={row.decision.status === "applicable" ? "default" : "secondary"}>{boundaryStatuses[row.decision.status]}</Badge>}
              {editable && <Button size="sm" variant={row.decision ? "ghost" : "outline"} className="h-7" onClick={() => setOpen(true)}>{row.decision ? "Edit" : "Screen"}</Button>}
            </span>
          )}
        </div>
        {(open || !row.decision) && <p className="text-sm">{row.question} <span className="text-muted-foreground">{row.hint}</span></p>}
        {row.decision && !open && <p className="text-xs text-muted-foreground">{row.decision.reason}</p>}
        {row.key === "cat3_fuel_energy" && <Link href={`/projects/${projectId}/category-3`} className="text-xs text-primary underline-offset-2 hover:underline">Calculate Category 3 automatically from your Scope 1 and 2 data</Link>}

        {open && editable && (
          <div className="space-y-3 rounded-md bg-muted/30 p-3">
            <div>
              <p className="text-xs font-medium mb-1.5">Which relevance criteria does it meet? Tick none if it is not relevant.</p>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {(Object.keys(relevanceCriteria) as Criterion[]).map((c) => (
                  <label key={c} className="flex items-start gap-2 text-sm cursor-pointer" title={relevanceCriteria[c].help}>
                    <Checkbox checked={criteria.includes(c)} onCheckedChange={() => toggle(c)} className="mt-0.5" />
                    <span>{relevanceCriteria[c].label}<span className="block text-xs text-muted-foreground">{relevanceCriteria[c].help}</span></span>
                  </label>
                ))}
              </div>
            </div>
            {criteria.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-xs font-medium">Planned method</p>
                  <Select value={method} onValueChange={setMethod}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>{row.methods.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Data: {row.data}</p>
                </div>
                <label className="flex items-center gap-2 text-sm self-center"><Checkbox checked={exclude} onCheckedChange={(v) => setExclude(!!v)} /> Relevant, but excluded from this inventory</label>
              </div>
            )}
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={criteria.length ? "Evidence or reasoning (optional)" : "Why it is not relevant, e.g. 'We sell services only' (optional)"} />
            <p className="text-xs text-muted-foreground">Will record: <span className="text-foreground">{boundaryStatuses[preview.status]}</span>. {preview.reason}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending} data-testid={`button-save-screen-${row.key}`}>{save.isPending && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{row.decision ? "Cancel" : "Later"}</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Scope 3 relevance screening: all 15 categories, industry suggestions, and the
 * GHG Protocol relevance criteria, saved as boundary decisions with reasons.
 */
export default function Scope3Screening() {
  // Reachable two ways: per inventory (/projects/:id/scope3-screening) and as a
  // top-level tool (/scope3-screening), where you pick the inventory first —
  // the same pattern Reduction Targets uses.
  const { id: routeId } = useParams<{ id?: string }>();
  const search = useSearch();
  const topLevel = !routeId;
  const { canWrite } = useAuth();
  const [industry, setIndustry] = useState<string | null>(null);
  const [picked, setPicked] = useState<string>(() => new URLSearchParams(search).get("project") || "");
  const id = routeId || picked;

  const { data: projects, isLoading: loadingProjects, isError: projectsFailed, refetch: retryProjects } =
    useQuery<Project[]>({ queryKey: ["/api/projects"], enabled: topLevel });
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id], enabled: !!id });
  const url = `/api/projects/${id}/scope3-screening${industry ? `?industry=${industry}` : ""}`;
  const { data, isLoading } = useQuery<Screening>({ queryKey: [url], enabled: !!id });
  const done = data?.categories.filter((c) => c.decision).length ?? 0;
  const relevant = data?.categories.filter((c) => c.decision?.status === "applicable").length ?? 0;

  const selectionState = topLevel
    ? projectSelectionState(id || null, projects, projectsFailed ? "error" : loadingProjects ? "loading" : "success")
    : "ready";

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      {!topLevel && project && <InventoryStepper project={project} />}
      <div>
        {!topLevel && <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>}
        <h1 className="text-2xl font-semibold flex items-center gap-2 mt-2"><ListChecks className="h-6 w-6 text-primary" /> Scope 3 screening</h1>
        <p className="text-muted-foreground mt-1 max-w-3xl">
          Decide which of the 15 Scope 3 categories matter, using the GHG Protocol relevance criteria. Each answer is saved as a
          boundary decision with its reason, so it appears in reports, disclosure readiness and the audit trail.
        </p>
      </div>

      {topLevel && (
        <Select value={id} onValueChange={setPicked}>
          <SelectTrigger className="w-full sm:w-80" data-testid="select-screening-project"><SelectValue placeholder="Select an inventory to screen..." /></SelectTrigger>
          <SelectContent>{(projects ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
        </Select>
      )}

      {topLevel && selectionState !== "ready" ? (
        selectionState === "none"
          ? <Card><CardContent className="py-12 text-center space-y-2" data-testid="screening-pick-project"><ListChecks className="h-10 w-10 text-muted-foreground mx-auto" /><p className="text-muted-foreground">Pick an inventory above to screen its 15 Scope 3 categories.</p></CardContent></Card>
          : <ProjectAccessNotice state={selectionState as "loading" | "unavailable" | "error"} retry={() => void retryProjects()} />
      ) : isLoading || !data ? <Skeleton className="h-64" /> : (
        <>
          <Card>
            <CardContent className="py-4 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-[220px] space-y-1.5">
                <div className="flex justify-between text-sm"><span>{done} of 15 categories screened</span><span className="text-muted-foreground">{relevant} relevant</span></div>
                <Progress value={(done / 15) * 100} />
              </div>
              <div className="w-full sm:w-64 space-y-1">
                <p className="text-xs text-muted-foreground">Suggestions for{data.clientIndustry ? ` (client: ${data.clientIndustry})` : ""}</p>
                <Select value={data.industry} onValueChange={setIndustry}>
                  <SelectTrigger className="h-8" data-testid="select-screening-industry"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(industryLabels).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          {data.locked && <p className="text-sm text-amber-700 dark:text-amber-400">This inventory is signed off and locked. Reopen it to change screening decisions.</p>}
          <div className="space-y-3">
            {data.categories.map((row) => (
              <CategoryCard key={row.key + (row.decision?.updatedAt ?? "")} row={row} projectId={id} editable={canWrite && !data.locked}
                isNext={row.key === data.categories.find((c) => !c.decision)?.key} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
