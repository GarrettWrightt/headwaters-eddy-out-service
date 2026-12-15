import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "wouter";
import { ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronUp, HelpCircle, ListChecks, Loader2, MinusCircle, Signpost, X } from "lucide-react";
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

type Choice = "yes" | "no" | "excluded";

function CategoryCard({ row, projectId, editable, isNext }: { row: Row; projectId: string; editable: boolean; isNext: boolean }) {
  const { toast } = useToast();
  // Recover exactly what was saved (criteria, method, note) so reopening a card never
  // loses a non-default method or note, and never re-ticks a criterion by accident.
  const saved = parseScreeningReason(row.decision?.reason);
  const savedChoice: Choice | null =
    row.decision?.status === "applicable" ? "yes"
    : row.decision?.status === "excluded" ? "excluded"
    : row.decision?.status === "not_relevant" ? "no" : null;
  const [choice, setChoice] = useState<Choice | null>(savedChoice);
  const [criteria, setCriteria] = useState<Criterion[]>(() => saved.criteria);
  const [method, setMethod] = useState<string>(() => (saved.method && row.methods.includes(saved.method) ? saved.method : row.methods[0]));
  const [note, setNote] = useState(() => saved.note);
  const [detailOpen, setDetailOpen] = useState(() => saved.criteria.length > 0);
  const [faqOpen, setFaqOpen] = useState(false);
  // Only the next unscreened category opens by itself; the rest stay one line until clicked.
  const [open, setOpen] = useState(isNext);
  useEffect(() => { setOpen(isNext); }, [row.decision?.updatedAt, isNext]);

  const save = useMutation({
    mutationFn: async () => {
      const relevant = choice === "yes" || choice === "excluded";
      const excluded = choice === "excluded";
      const d = screeningDecision(relevant ? criteria : [], relevant ? method : null, note, excluded, relevant);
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

  const choiceBtn = (value: Choice, icon: JSX.Element, text: string) => (
    <button
      type="button"
      onClick={() => setChoice(value)}
      data-testid={`choice-${value}-${row.key}`}
      aria-pressed={choice === value}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
        choice === value ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
      }`}
    >
      {icon}{text}
    </button>
  );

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

        {/* Collapsed-but-decided: show the plain decision line. */}
        {row.decision && !open && <p className="text-xs text-muted-foreground">{row.decision.reason}</p>}

        {open && (
          <div className="space-y-3">
            {/* Plain-language explanation + a concrete example — the detail people asked for. */}
            <div className="rounded-md border bg-muted/20 p-3 text-sm space-y-1.5" data-testid={`screen-explain-${row.key}`}>
              <p>{row.plain}</p>
              <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">For example:</span> {row.example}</p>
              {row.recordedT > 0 && <p className="text-xs text-primary">You've already recorded data here, so this category is in your inventory.</p>}
              {row.hint && row.recordedT === 0 && <p className="text-xs text-muted-foreground">{row.hint}</p>}
            </div>

            {/* Decision helper for the tricky categories (transport): the first
                "yes" tells you the bucket, including when it is really Scope 1. */}
            {row.decisionHelper && row.decisionHelper.length > 0 && (
              <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-sm space-y-1.5" data-testid={`screen-helper-${row.key}`}>
                <p className="flex items-center gap-1.5 text-xs font-semibold"><Signpost className="h-3.5 w-3.5 text-primary" /> Which bucket does it go in? First yes wins.</p>
                <ol className="list-decimal pl-5 space-y-1 text-xs text-muted-foreground">
                  {row.decisionHelper.map((step, i) => <li key={i}>{step}</li>)}
                </ol>
              </div>
            )}

            {/* "Which section?" edge cases — the real questions people ask, tucked
                behind a toggle so the card stays short. */}
            {row.faq && row.faq.length > 0 && (
              <div className="rounded-md border">
                <button type="button" onClick={() => setFaqOpen((v) => !v)} className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-muted/50" data-testid={`faq-toggle-${row.key}`}>
                  <span className="flex items-center gap-1.5"><HelpCircle className="h-3.5 w-3.5 text-primary" /> Which section does it go in? {row.faq.length} common cases</span>
                  {faqOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {faqOpen && (
                  <ul className="space-y-2 border-t p-3" data-testid={`faq-list-${row.key}`}>
                    {row.faq.map((item, i) => (
                      <li key={i} className="text-xs">
                        <p className="font-medium text-foreground">{item.q}</p>
                        <p className="text-muted-foreground">{item.a}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {row.key === "cat3_fuel_energy" && <Link href={`/projects/${projectId}/category-3`} className="text-xs text-primary underline-offset-2 hover:underline">Calculate this automatically from your Scope 1 and 2 data →</Link>}

            {editable ? (
              <div className="space-y-3">
                {/* The decision, as a plain question with three clear answers. */}
                <p className="text-sm font-medium">{row.question}</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {choiceBtn("yes", <Check className="h-4 w-4" />, "Yes — include it")}
                  {choiceBtn("no", <X className="h-4 w-4" />, "No — not relevant")}
                  {choiceBtn("excluded", <MinusCircle className="h-4 w-4" />, "Relevant, but leaving out")}
                </div>

                {/* Yes: optional detail for the audit trail, tucked away by default. */}
                {choice === "yes" && (
                  <div className="rounded-md border">
                    <button type="button" onClick={() => setDetailOpen((v) => !v)} className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-muted/50" data-testid={`toggle-detail-${row.key}`}>
                      <span>Add detail for your records {criteria.length > 0 ? `(${criteria.length} reason${criteria.length === 1 ? "" : "s"})` : "(optional)"}</span>
                      {detailOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    {detailOpen && (
                      <div className="space-y-3 border-t p-3">
                        <div>
                          <p className="text-xs font-medium mb-1.5">Why does it matter? (optional — pick any that are true)</p>
                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {(Object.keys(relevanceCriteria) as Criterion[]).map((c) => (
                              <label key={c} className="flex items-start gap-2 text-sm cursor-pointer">
                                <Checkbox checked={criteria.includes(c)} onCheckedChange={() => toggle(c)} className="mt-0.5" />
                                <span>{relevanceCriteria[c].label}<span className="block text-xs text-muted-foreground">{relevanceCriteria[c].help}</span></span>
                              </label>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs font-medium">How will you measure it?</p>
                          <Select value={method} onValueChange={setMethod}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{row.methods.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground">Where to find it: {row.data}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* A note, framed for whichever answer they gave. */}
                {choice !== null && (
                  <Input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    data-testid={`note-screen-${row.key}`}
                    placeholder={
                      choice === "no" ? "Why doesn't it apply? e.g. 'We sell services only' (optional)"
                      : choice === "excluded" ? "Why leave it out, and when will you add it?"
                      : "Any notes for your records (optional)"
                    }
                  />
                )}

                <div className="flex gap-2">
                  <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || choice === null} data-testid={`button-save-screen-${row.key}`}>{save.isPending && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{row.decision ? "Cancel" : "Later"}</Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Read-only access: an editor can screen this category.</p>
            )}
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
          Scope 3 is everything outside your own walls — your suppliers, travel, waste, and the products you sell.
          Go through the 15 categories and tell us which ones apply to your business. Each card explains what it means
          with a real example, so you don't need to be an expert. Your answers flow into your reports and audit trail.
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
            {/* Open the next unscreened card so the page guides you. When the plan has
                already decided every category, open the first one anyway, so its plain
                explanation and choices show instead of a wall of collapsed rows. */}
            {(() => {
              const firstOpenKey = data.categories.find((c) => !c.decision)?.key ?? data.categories[0]?.key;
              return data.categories.map((row) => (
                <CategoryCard key={row.key + (row.decision?.updatedAt ?? "")} row={row} projectId={id} editable={canWrite && !data.locked}
                  isNext={row.key === firstOpenKey} />
              ));
            })()}
          </div>
        </>
      )}
    </div>
  );
}
