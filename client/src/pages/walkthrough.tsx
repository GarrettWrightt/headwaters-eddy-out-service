import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Circle, Compass, ExternalLink, Leaf, Lightbulb, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useInventorySetup } from "@/hooks/use-inventory-setup";
import { InventoryStepper, ProjectAccessNotice } from "@/components/inventory-workspace";
import { ScopeQuickAdd } from "@/components/scope-quick-add";
import { DocDropzone } from "@/components/doc-dropzone";
import { summarizeSetup, signoffReadiness, workflowLinks } from "@/lib/inventory-workflow";
import { effectiveBoundary, boundaryStatuses, type InventoryBoundary } from "@shared/inventory-boundary";
import { scopeCategories, type EmissionEntry, type Project } from "@shared/schema";
import type { Suggestion } from "@shared/macc";

type PlanAction = { id: string; name: string; scope: number | null; abatementT: number; costPerTonne: number | null; status: string; category: string };
interface Plan {
  scopeT: Record<number, number>;
  currentT: number;
  actions: PlanAction[];
  suggestions: Suggestion[];
  totals: { abatementT: number; annualNetCost: number; capex: number };
}

const SCOPES = [
  { n: 1, label: "Direct emissions", blurb: "Fuel you burn and sources you own or control — boilers, vehicles, refrigerants." },
  { n: 2, label: "Purchased energy", blurb: "The electricity, heat, steam and cooling you buy." },
  { n: 3, label: "Value chain", blurb: "Everything indirect — suppliers, travel, commuting, waste, the products you sell." },
] as const;

const tonnes = (n: number | undefined | null) =>
  n === undefined || n === null ? "—" : `${n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 1 })} t`;
const kg = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 0 })} kg`;
const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString()}`;

function catLabel(scope: number, key: string | null | undefined): string {
  if (!key) return "Uncategorized";
  const list = (scopeCategories as unknown as Record<number, readonly { key: string; label: string }[]>)[scope] ?? [];
  return list.find((c) => c.key === key)?.label ?? key;
}

export default function Walkthrough() {
  const { id = "" } = useParams<{ id: string }>();
  const projectQ = useQuery<Project>({ queryKey: ["/api/projects", id] });

  if (projectQ.isPending || projectQ.isError || !projectQ.data) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
        <ProjectAccessNotice state={projectQ.isError ? "error" : "loading"} retry={() => void projectQ.refetch()} />
      </div>
    );
  }
  return <WalkthroughBody project={projectQ.data} />;
}

function WalkthroughBody({ project }: { project: Project }) {
  const { canWrite } = useAuth();
  const search = useSearch();
  const initial = Number(new URLSearchParams(search).get("scope"));
  const [scope, setScope] = useState<number>(initial >= 1 && initial <= 3 ? initial : 1);
  const [manualOpen, setManualOpen] = useState<Record<number, boolean>>({});

  const links = workflowLinks(project.id);
  const entriesQ = useQuery<EmissionEntry[]>({ queryKey: ["/api/projects", project.id, "entries"], staleTime: 30_000 });
  const planQ = useQuery<Plan>({ queryKey: [`/api/projects/${project.id}/reduction-plan`] });
  const { steps } = useInventorySetup(project);
  const progress = summarizeSetup(steps);
  const readiness = signoffReadiness(steps);

  const entries = entriesQ.data ?? [];
  const byScope = useMemo(() => {
    const map: Record<number, EmissionEntry[]> = { 1: [], 2: [], 3: [] };
    for (const e of entries) (map[e.scope] ??= []).push(e);
    return map;
  }, [entries]);
  const scopeKg = (n: number) => byScope[n].reduce((s, e) => s + (e.totalCo2e ?? 0), 0);
  const hasEntries = (n: number) => byScope[n].length > 0;

  const plan = planQ.data;
  const boundary = (project.inventoryBoundary ?? {}) as InventoryBoundary;
  const current = SCOPES.find((s) => s.n === scope)!;
  const decision = effectiveBoundary(boundary, scope);
  const scopeEntries = byScope[scope];
  const scopeTonnes = plan?.scopeT?.[scope];
  const scopeActions = (plan?.actions ?? []).filter((a) => a.scope === scope);
  const scopeSuggestions = (plan?.suggestions ?? []).filter((s) => s.scope === scope);
  const scopeAbatement = scopeActions.reduce((s, a) => s + (a.abatementT ?? 0), 0);
  const addOpen = manualOpen[scope] ?? scopeEntries.length === 0;
  const toggleAdd = () => setManualOpen((prev) => ({ ...prev, [scope]: !addOpen }));

  // Rail: after you save numbers for a scope, move on to the next one that
  // still needs data. It waits a few seconds and shows a "stay here" escape,
  // and only offers once per scope so adding a second line never hijacks you.
  const [pendingNext, setPendingNext] = useState<number | null>(null);
  const advanceTimer = useRef<number | null>(null);
  const advancedFrom = useRef<Set<number>>(new Set());
  const clearAdvance = () => {
    if (advanceTimer.current) { window.clearTimeout(advanceTimer.current); advanceTimer.current = null; }
    setPendingNext(null);
  };
  useEffect(() => () => { if (advanceTimer.current) window.clearTimeout(advanceTimer.current); }, []);
  const goToScope = (n: number) => { clearAdvance(); setScope(n); };
  const onScopeSaved = () => {
    const from = scope;
    if (from >= 3 || advancedFrom.current.has(from)) return;
    const next = from + 1;
    if ((byScope[next]?.length ?? 0) > 0) return; // next scope already has data
    advancedFrom.current.add(from);
    setPendingNext(next);
    advanceTimer.current = window.setTimeout(() => {
      setScope(next);
      setPendingNext(null);
      advanceTimer.current = null;
    }, 3500);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" data-testid="page-walkthrough">
      <InventoryStepper project={project} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Compass className="h-5 w-5 text-primary" />
          <h1 className="text-xl font-semibold" data-testid="text-walkthrough-title">Inventory walkthrough</h1>
        </div>
        <div className="flex items-center gap-1">
          <Link href={links.dashboard}><Button variant="ghost" size="sm" className="gap-1" data-testid="link-walkthrough-dashboard"><TrendingUp className="h-4 w-4" /> Dashboard</Button></Link>
          <Link href={`${links.project}?view=1`}><Button variant="ghost" size="sm" className="gap-1" data-testid="link-walkthrough-project"><ArrowLeft className="h-4 w-4" /> Back to project</Button></Link>
        </div>
      </div>

      {/* At a glance */}
      <Card data-testid="walkthrough-glance">
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Setup progress</p>
            <p className="text-2xl font-semibold" data-testid="glance-progress">{progress.pct}%</p>
            <p className="text-xs text-muted-foreground">{progress.done} of {progress.total} steps done</p>
          </div>
          {SCOPES.map((s) => (
            <div key={s.n}>
              <p className="text-xs text-muted-foreground">Scope {s.n}</p>
              <p className="text-2xl font-semibold" data-testid={`glance-scope-${s.n}`}>{tonnes(plan?.scopeT?.[s.n])}</p>
              <p className="text-xs text-muted-foreground">{byScope[s.n].length} {byScope[s.n].length === 1 ? "entry" : "entries"}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Fast path: upload a document, we sort it into scopes */}
      {canWrite && <DocDropzone projectId={project.id} projectCountry={project.country ?? undefined} />}

      {/* Scope pills */}
      <div className="flex flex-wrap items-center gap-2" data-testid="walkthrough-scope-nav">
        {SCOPES.map((s) => {
          const active = s.n === scope;
          return (
            <button
              key={s.n}
              type="button"
              onClick={() => goToScope(s.n)}
              data-testid={`walkthrough-scope-pill-${s.n}`}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
            >
              {hasEntries(s.n) ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
              Scope {s.n}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main column: the current scope */}
        <div className="min-w-0 space-y-4" data-testid="walkthrough-current-scope">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg">Scope {scope} · {current.label}</CardTitle>
                <Badge variant="outline" data-testid="walkthrough-scope-total">{scopeTonnes !== undefined ? tonnes(scopeTonnes) : kg(scopeKg(scope))}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{current.blurb}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {pendingNext !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm" data-testid="walkthrough-advance-banner">
                  <span className="flex items-center gap-1.5"><ArrowRight className="h-4 w-4 text-primary" /> Saved. Moving to Scope {pendingNext} in a moment…</span>
                  <span className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={clearAdvance} data-testid="button-advance-stay">Stay on Scope {scope}</Button>
                    <Button size="sm" onClick={() => goToScope(pendingNext)} data-testid="button-advance-now">Go now</Button>
                  </span>
                </div>
              )}

              {/* Boundary for this scope */}
              <div className="rounded-md border bg-muted/30 p-3 text-sm" data-testid="walkthrough-boundary">
                <span className="font-medium">Boundary: </span>
                {decision ? (
                  <span>{boundaryStatuses[decision.status]}{decision.reason ? ` — ${decision.reason}` : ""}</span>
                ) : (
                  <span className="text-muted-foreground">No decision recorded for this scope yet. <Link href={links.boundary} className="text-primary underline underline-offset-2">Set the boundary</Link>.</span>
                )}
              </div>

              {/* Entries for this scope */}
              {entriesQ.isError ? (
                <p className="rounded-md border p-3 text-sm" role="alert">Saved entries could not be loaded. Retry from the project page.</p>
              ) : scopeEntries.length === 0 ? (
                <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="walkthrough-scope-empty">
                  No Scope {scope} entries yet. Add data below, or mark this scope not relevant in the boundary.
                </div>
              ) : (
                <div className="rounded-md border" data-testid="walkthrough-entry-list">
                  {scopeEntries.slice(0, 8).map((e) => (
                    <div key={e.id} className="flex items-center justify-between gap-3 border-t px-3 py-2 text-sm first:border-t-0" data-testid={`walkthrough-entry-${e.id}`}>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{e.description}</p>
                        <p className="text-xs text-muted-foreground">{catLabel(scope, e.scopeCategory)}</p>
                      </div>
                      <span className="shrink-0 tabular-nums text-muted-foreground">{kg(e.totalCo2e ?? 0)}</span>
                    </div>
                  ))}
                  {scopeEntries.length > 8 && <p className="border-t px-3 py-2 text-xs text-muted-foreground">+{scopeEntries.length - 8} more. See all on the project page.</p>}
                </div>
              )}

              {/* Inline entry + actions for this scope */}
              {canWrite ? (
                <div className="space-y-3">
                  <div className="rounded-md border" data-testid="walkthrough-add-panel">
                    <button
                      type="button"
                      onClick={toggleAdd}
                      aria-expanded={addOpen}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/50"
                      data-testid="button-toggle-quick-add"
                    >
                      <span>Enter Scope {scope} numbers here</span>
                      {addOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    </button>
                    {addOpen && (
                      <div className="border-t p-3">
                        <ScopeQuickAdd
                          projectId={project.id}
                          scope={scope}
                          projectCountry={project.country ?? undefined}
                          onSaved={onScopeSaved}
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="walkthrough-actions">
                    <span>More ways to add:</span>
                    <Link href={links.guided} className="text-primary underline underline-offset-2">Full guided entry</Link>
                    <Link href={links.csv} className="text-primary underline underline-offset-2">Import a spreadsheet</Link>
                    {scope === 3 && <Link href={links.screening} className="text-primary underline underline-offset-2">Screen Scope 3 categories</Link>}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Read-only access: an editor can add or correct data here.</p>
              )}
            </CardContent>
          </Card>

          {/* Step navigation */}
          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" className="gap-1" disabled={scope === 1} onClick={() => goToScope(scope - 1)} data-testid="button-walkthrough-back">
              <ArrowLeft className="h-4 w-4" /> Scope {scope - 1 || 1}
            </Button>
            {scope < 3 ? (
              <Button size="sm" className="gap-1" onClick={() => goToScope(scope + 1)} data-testid="button-walkthrough-continue">
                Continue to Scope {scope + 1} <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Link href={links.project}>
                <Button size="sm" className="gap-1" data-testid="button-walkthrough-finish">
                  Finish — review and sign off <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            )}
          </div>

          {scope === 3 && (
            <div className="rounded-md border bg-muted/30 p-3 text-sm" data-testid="walkthrough-finish-note">
              {readiness.ready
                ? "Everything is in place. Head to the project page to submit for sign-off."
                : `${readiness.openCount} ${readiness.openCount === 1 ? "thing is" : "things are"} still open before sign-off — you can settle them on the project page, or sign off anyway.`}
            </div>
          )}
        </div>

        {/* Reductionate side panel */}
        <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start" data-testid="reductionate-panel">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2">
                <Leaf className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">Reductionate</CardTitle>
              </div>
              <p className="text-xs text-muted-foreground">Cut emissions as you go. Scoped to Scope {scope}.</p>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-muted-foreground">Scope {scope} now</span>
                <span className="font-semibold tabular-nums">{tonnes(scopeTonnes)}</span>
              </div>

              {planQ.isError && <p className="text-xs text-muted-foreground">Reduction data could not be loaded right now.</p>}

              {/* Logged actions */}
              {scopeActions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium">Your planned actions</p>
                  {scopeActions.map((a) => (
                    <div key={a.id} className="rounded-md border p-2" data-testid={`reductionate-action-${a.id}`}>
                      <p className="font-medium leading-tight">{a.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {tonnes(a.abatementT)}/yr{a.costPerTonne !== null ? ` · ${money(a.costPerTonne)}/t` : ""}
                      </p>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">Planned abatement this scope: {tonnes(scopeAbatement)}/yr</p>
                </div>
              )}

              {/* Suggestions from the inventory */}
              {scopeSuggestions.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1 text-xs font-medium"><Lightbulb className="h-3.5 w-3.5" /> Ideas from your data</p>
                  {scopeSuggestions.slice(0, 4).map((s, i) => (
                    <div key={`${s.name}-${i}`} className="rounded-md border border-dashed p-2" data-testid={`reductionate-suggestion-${i}`}>
                      <p className="font-medium leading-tight">{s.name}</p>
                      <p className="text-xs text-muted-foreground">~{tonnes(s.abatementT)}/yr · {s.assumption}</p>
                    </div>
                  ))}
                </div>
              )}

              {!planQ.isError && scopeActions.length === 0 && scopeSuggestions.length === 0 && (
                <p className="text-xs text-muted-foreground" data-testid="reductionate-empty">
                  {hasEntries(scope)
                    ? "No reduction ideas for this scope yet. Open the full plan to add actions."
                    : "Add Scope " + scope + " data to see reduction ideas here."}
                </p>
              )}

              <Link href={links.reductions} className="flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-4" data-testid="link-walkthrough-reduction-plan">
                Open the full reduction plan <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
