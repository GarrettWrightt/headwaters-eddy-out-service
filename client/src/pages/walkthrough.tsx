import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, ChevronUp, Circle, Compass, ExternalLink, Flag, Leaf, Lightbulb, Sparkles, TrendingUp, Upload } from "lucide-react";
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
import { SCOPE_STEPS } from "@/lib/guided-questions";
import { countryUnitText } from "@shared/activity-units";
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

// The flow, left to right: a start ramp, the three scopes, then a finish line.
const FLOW = [
  { step: 0, key: "start", label: "Start" },
  { step: 1, key: "scope1", label: "Scope 1" },
  { step: 2, key: "scope2", label: "Scope 2" },
  { step: 3, key: "scope3", label: "Scope 3" },
  { step: 4, key: "finish", label: "Finish" },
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

// If a scanned bill left prefill values for this project, the first scope (1–3)
// whose questions match one of those rows, so the walkthrough can open there.
function firstScopeWithPrefill(projectId: string): number | null {
  try {
    const raw = sessionStorage.getItem(`headwaters.pdf_prefill.${projectId}`);
    if (!raw) return null;
    const rows = JSON.parse(raw) as Array<{ scopeCategory?: string }>;
    if (!Array.isArray(rows) || !rows.length) return null;
    const cats = new Set(rows.map((r) => r.scopeCategory));
    for (const n of [1, 2, 3]) {
      const step = SCOPE_STEPS.find((s) => s.scope === n);
      if (step && step.questions.some((q) => cats.has(q.scopeCategory))) return n;
    }
  } catch { /* ignore */ }
  return null;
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
  const initialScope = Number(new URLSearchParams(search).get("scope"));
  // step: 0 = start/upload, 1..3 = each scope, 4 = finish
  const [step, setStep] = useState<number>(initialScope >= 1 && initialScope <= 3 ? initialScope : 0);
  const [manualOpen, setManualOpen] = useState<Record<number, boolean>>({});
  const [readyOpen, setReadyOpen] = useState<Record<number, boolean>>({});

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
  const totalEntries = entries.length;

  // Carry a returning person to where they left off: the first scope with no
  // data, or the finish line once every scope has something. A fresh inventory
  // opens on Start. A deep link with ?scope=N always wins. Runs once.
  const didInit = useRef(false);
  useEffect(() => {
    if (didInit.current) return;
    if (!entriesQ.isSuccess) return;
    didInit.current = true;
    if (initialScope >= 1 && initialScope <= 3) return; // deep link wins
    const prefillScope = firstScopeWithPrefill(project.id); // scanned-bill values land you on their scope
    if (prefillScope) { setStep(prefillScope); return; }
    if (totalEntries === 0) { setStep(0); return; }
    const firstEmpty = [1, 2, 3].find((n) => !hasEntries(n));
    setStep(firstEmpty ?? 4);
  }, [entriesQ.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  const plan = planQ.data;
  const boundary = (project.inventoryBoundary ?? {}) as InventoryBoundary;
  const onStart = step === 0;
  const onFinish = step === 4;
  const scope = Math.min(Math.max(step, 1), 3); // the scope in focus on steps 1..3
  const current = SCOPES.find((s) => s.n === scope)!;
  const scopeStep = SCOPE_STEPS.find((s) => s.scope === scope);
  const readyIsOpen = readyOpen[scope] ?? true;
  const decision = effectiveBoundary(boundary, scope);
  const scopeEntries = byScope[scope];
  const scopeTonnes = plan?.scopeT?.[scope];
  const scopeActions = (plan?.actions ?? []).filter((a) => a.scope === scope);
  const scopeSuggestions = (plan?.suggestions ?? []).filter((s) => s.scope === scope);
  const scopeAbatement = scopeActions.reduce((s, a) => s + (a.abatementT ?? 0), 0);
  const addOpen = manualOpen[scope] ?? scopeEntries.length === 0;
  const toggleAdd = () => setManualOpen((prev) => ({ ...prev, [scope]: !addOpen }));
  const totalT = plan?.currentT;
  const totalKg = entries.reduce((s, e) => s + (e.totalCo2e ?? 0), 0);

  // Rail: once you save, move on on its own. From a scope it goes to the next
  // scope that still needs data; from Scope 3 it goes to the finish line. It
  // waits a few seconds with a "stay here" escape, and fires once per step so a
  // second line never hijacks you.
  const [pendingNext, setPendingNext] = useState<number | null>(null);
  const advanceTimer = useRef<number | null>(null);
  const advancedFrom = useRef<Set<number>>(new Set());
  const clearAdvance = () => {
    if (advanceTimer.current) { window.clearTimeout(advanceTimer.current); advanceTimer.current = null; }
    setPendingNext(null);
  };
  useEffect(() => () => { if (advanceTimer.current) window.clearTimeout(advanceTimer.current); }, []);
  const goToStep = (n: number) => { clearAdvance(); setStep(Math.min(Math.max(n, 0), 4)); };
  const queueAdvance = (next: number) => {
    setPendingNext(next);
    advanceTimer.current = window.setTimeout(() => {
      setStep(next);
      setPendingNext(null);
      advanceTimer.current = null;
    }, 3500);
  };
  const onScopeSaved = () => {
    const from = scope;
    // Keep this scope's panel open so the "added" confirmation stays visible
    // even though the scope now has entries (which would otherwise collapse it).
    setManualOpen((prev) => ({ ...prev, [from]: true }));
    if (advancedFrom.current.has(from)) return;
    const next = from + 1; // 2, 3, or 4 (finish)
    if (next <= 3 && (byScope[next]?.length ?? 0) > 0) return; // next scope already has data
    advancedFrom.current.add(from);
    queueAdvance(next);
  };
  // After an upload fills entries, slide into Scope 1 to keep the flow moving.
  const onUploadSaved = () => { if (step === 0) queueAdvance(1); };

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

      {/* The flow rail: where you are, and what's done */}
      <nav className="flex items-center gap-1 overflow-x-auto pb-1" data-testid="walkthrough-scope-nav" aria-label="Walkthrough steps">
        {FLOW.map((f, i) => {
          const active = f.step === step;
          const done = f.step === 0 ? totalEntries > 0
            : f.step === 4 ? Boolean(project.submittedAt || project.lockedAt)
            : hasEntries(f.step);
          const Icon = f.step === 0 ? Upload : f.step === 4 ? Flag : null;
          return (
            <div key={f.key} className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => goToStep(f.step)}
                data-testid={f.step >= 1 && f.step <= 3 ? `walkthrough-scope-pill-${f.step}` : `button-step-${f.key}`}
                aria-current={active ? "step" : undefined}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : done ? "border-primary/40 bg-card hover:bg-muted" : "bg-card hover:bg-muted"}`}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : Icon ? <Icon className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                {f.label}
              </button>
              {i < FLOW.length - 1 && <ArrowRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </div>
          );
        })}
      </nav>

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

      {pendingNext !== null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm" data-testid="walkthrough-advance-banner">
          <span className="flex items-center gap-1.5"><ArrowRight className="h-4 w-4 text-primary" /> Saved. {pendingNext === 4 ? "Taking you to the finish line" : `Moving to Scope ${pendingNext}`} in a moment…</span>
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={clearAdvance} data-testid="button-advance-stay">Stay here</Button>
            <Button size="sm" onClick={() => goToStep(pendingNext)} data-testid="button-advance-now">Go now</Button>
          </span>
        </div>
      )}

      {/* ─────────────────────────── START ─────────────────────────── */}
      {onStart && (
        <div className="space-y-4" data-testid="walkthrough-start">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">Let's build your carbon inventory</CardTitle>
              <p className="text-sm text-muted-foreground">
                Two ways in, and you can mix them. Upload a bill and we'll read it and file every line into the right scope, or answer a few plain questions one at a time. Nothing here is permanent — you can change any number later.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {canWrite && <DocDropzone projectId={project.id} projectCountry={project.country ?? undefined} onSaved={onUploadSaved} />}
              <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button className="gap-1" onClick={() => goToStep(1)} data-testid="button-start-questions">
                  <Sparkles className="h-4 w-4" /> {totalEntries > 0 ? "Continue your inventory" : "Answer a few questions instead"} <ArrowRight className="h-4 w-4" />
                </Button>
                <span className="text-xs text-muted-foreground">We'll walk Scope 1, then 2, then 3 — one question at a time.</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ─────────────────────────── SCOPE STEPS ─────────────────────────── */}
      {!onStart && !onFinish && (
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
                {/* Boundary for this scope */}
                <div className="rounded-md border bg-muted/30 p-3 text-sm" data-testid="walkthrough-boundary">
                  <span className="font-medium">Boundary: </span>
                  {decision ? (
                    <span>{boundaryStatuses[decision.status]}{decision.reason ? ` — ${decision.reason}` : ""}</span>
                  ) : (
                    <span className="text-muted-foreground">No decision recorded for this scope yet. <Link href={links.boundary} className="text-primary underline underline-offset-2">Set the boundary</Link>.</span>
                  )}
                </div>

                {/* What to have ready — the one genuinely helpful bit of the
                    old setup wizard, so people can gather bills before they type. */}
                {scopeStep && scopeStep.documentsNeeded.length > 0 && (
                  <div className="rounded-md border" data-testid="walkthrough-ready">
                    <button
                      type="button"
                      onClick={() => setReadyOpen((prev) => ({ ...prev, [scope]: !readyIsOpen }))}
                      aria-expanded={readyIsOpen}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/50"
                      data-testid="button-toggle-ready"
                    >
                      <span className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-primary" /> What to have ready for Scope {scope}</span>
                      {readyIsOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    </button>
                    {readyIsOpen && (
                      <ul className="space-y-1.5 border-t px-3 py-3 text-sm">
                        {scopeStep.documentsNeeded.map((doc, i) => (
                          <li key={i} className="flex gap-2">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span><span className="font-medium">{doc.label}</span> <span className="text-muted-foreground">— {countryUnitText(doc.example, project.country ?? "US")}</span></span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Inline entry comes first: the question you answer right now */}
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
                        <span>Answer Scope {scope} questions</span>
                        {addOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                      </button>
                      {addOpen && (
                        <div className="border-t p-3">
                          <ScopeQuickAdd
                            projectId={project.id}
                            scope={scope}
                            projectCountry={project.country ?? undefined}
                            boundary={boundary}
                            periodStart={project.reportingPeriodStart}
                            periodEnd={project.reportingPeriodEnd}
                            onSaved={onScopeSaved}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="walkthrough-actions">
                      <span>More ways to add:</span>
                      <Link href={links.csv} className="text-primary underline underline-offset-2">Import a spreadsheet</Link>
                      {scope === 3 && <Link href={links.screening} className="text-primary underline underline-offset-2">Screen Scope 3 categories</Link>}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Read-only access: an editor can add or correct data here.</p>
                )}

                {/* What's already in this scope */}
                {entriesQ.isError ? (
                  <p className="rounded-md border p-3 text-sm" role="alert">Saved entries could not be loaded. Retry from the project page.</p>
                ) : scopeEntries.length === 0 ? (
                  <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="walkthrough-scope-empty">
                    Nothing in Scope {scope} yet. Answer the questions above, upload a bill back on Start, or mark this scope not relevant in the boundary.
                  </div>
                ) : (
                  <div className="rounded-md border" data-testid="walkthrough-entry-list">
                    <p className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">In Scope {scope} so far</p>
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
              </CardContent>
            </Card>

            {/* Step navigation */}
            <div className="flex items-center justify-between">
              <Button variant="outline" size="sm" className="gap-1" onClick={() => goToStep(step - 1)} data-testid="button-walkthrough-back">
                <ArrowLeft className="h-4 w-4" /> {step - 1 === 0 ? "Start" : `Scope ${step - 1}`}
              </Button>
              {scope < 3 ? (
                <Button size="sm" className="gap-1" onClick={() => goToStep(step + 1)} data-testid="button-walkthrough-continue">
                  Continue to Scope {scope + 1} <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button size="sm" className="gap-1" onClick={() => goToStep(4)} data-testid="button-walkthrough-continue">
                  Continue to finish <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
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
      )}

      {/* ─────────────────────────── FINISH ─────────────────────────── */}
      {onFinish && (
        <div className="space-y-4" data-testid="walkthrough-finish">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2">
                <Flag className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">Here's your footprint</CardTitle>
              </div>
              <p className="text-sm text-muted-foreground">This is everything you've entered, totalled up. One more step: review it and sign off.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">Total footprint</p>
                <p className="text-3xl font-semibold" data-testid="finish-total">{totalT !== undefined ? tonnes(totalT) : kg(totalKg)}</p>
                <p className="text-xs text-muted-foreground">{totalEntries} {totalEntries === 1 ? "entry" : "entries"} across all scopes</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {SCOPES.map((s) => (
                  <button key={s.n} type="button" onClick={() => goToStep(s.n)} className="rounded-lg border p-3 text-left hover:bg-muted/50" data-testid={`finish-scope-${s.n}`}>
                    <p className="text-xs text-muted-foreground">Scope {s.n}</p>
                    <p className="text-xl font-semibold">{tonnes(plan?.scopeT?.[s.n])}</p>
                    <p className="text-xs text-muted-foreground">{byScope[s.n].length} {byScope[s.n].length === 1 ? "entry" : "entries"} · edit</p>
                  </button>
                ))}
              </div>
              <div className="rounded-md border bg-muted/30 p-3 text-sm" data-testid="walkthrough-finish-note">
                {readiness.ready
                  ? "Everything is in place. Sign off to lock this inventory and generate the report."
                  : `${readiness.openCount} ${readiness.openCount === 1 ? "thing is" : "things are"} still open before sign-off — you can settle them on the project page, or sign off anyway.`}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={links.project}>
                  <Button className="gap-1" data-testid="button-walkthrough-finish">
                    Review &amp; sign off <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href={links.dashboard}>
                  <Button variant="outline" className="gap-1" data-testid="button-finish-dashboard">
                    <TrendingUp className="h-4 w-4" /> See the dashboard
                  </Button>
                </Link>
                <Button variant="ghost" size="sm" className="gap-1" onClick={() => goToStep(3)} data-testid="button-finish-back">
                  <ArrowLeft className="h-4 w-4" /> Back to Scope 3
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
