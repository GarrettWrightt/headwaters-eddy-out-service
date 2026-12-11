import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { openAssistant } from "@/components/assistant-widget";
import { SCOPE_STEPS, FACTOR_SOURCE, COUNTRY_LIST } from "@/lib/guided-questions";
import {
  Compass,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Loader2,
  HelpCircle,
  PartyPopper,
  Building2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  ScanLine,
  MapPin,
  Info,
  Globe,
  ListChecks,
} from "lucide-react";
import type { Project, Client, EmissionFactor } from "@shared/schema";
import { questionForCountry, factorSearchQuery, factorSourceForQuestion, prefillQuestionQuantity } from "@/lib/activity-guidance";
import { countryUnitText, convertActivity, activityDenominator } from "@shared/activity-units";
import { ProjectLocationFields } from "@/components/project-location-fields";
import { ActivityInputGuidance, ActivityConversion } from "@/components/activity-input-guidance";
import { InventoryProjectNav, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState, workflowLinks } from "@/lib/inventory-workflow";
import { boundaryHasDecisions, guidedCategoryInScope } from "@/lib/guided-rightsize";
import type { InventoryBoundary } from "@shared/inventory-boundary";

interface BestMatchResult {
  factor: EmissionFactor | null;
  matchType: "country" | "regional" | "global";
}

export default function Guided() {
  const { toast } = useToast();
  const { user, canWrite } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const requestedProject = new URLSearchParams(search).get("project");
  const initializedProject = useRef("");

  // step: 0 = setup, 1..3 = scope steps, 4 = done
  const [step, setStep] = useState(0);
  const [projectId, setProjectId] = useState<string>(requestedProject || "");
  const [newName, setNewName] = useState("");
  const [country, setCountry] = useState("");
  // State/province and eGRID subregion: refine factor matching below the country.
  const [subLocation, setSubLocation] = useState<{ stateProvince?: string | null; gridSubregion?: string | null }>({});
  const [creatingProject, setCreatingProject] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [prefillBanner, setPrefillBanner] = useState(false);
  const { data: projects, isError: projectsFailed, isPending: projectsPending, refetch: retryProjects } = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const { data: clients } = useQuery<Client[]>({ queryKey: ["/api/clients"] });

  // Planner pre-fill: skipped question keys derived from data-planner selections
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(new Set());
  const [plannerBanner, setPlannerBanner] = useState(false);
  const [boundaryBanner, setBoundaryBanner] = useState(true);

  useEffect(() => {
    const raw = localStorage.getItem("headwaters.planner_prefill");
    if (!raw) return;
    try {
      const p = JSON.parse(raw) as {
        country?: string;
        name?: string;
        hasGasHeating: boolean;
        hasVehicles: boolean;
        hasRefrigeration: boolean;
        hasElectricity: boolean;
        hasDistrictHeat: boolean;
        scope3: Record<string, boolean>;
      };
      localStorage.removeItem("headwaters.planner_prefill");
      if (p.country) setCountry(p.country);
      if (p.name) setNewName(p.name);
      const skipped = new Set<string>();
      if (!p.hasGasHeating) skipped.add("natural_gas");
      if (!p.hasVehicles) { skipped.add("fleet_diesel"); skipped.add("fleet_petrol"); }
      if (!p.hasRefrigeration) skipped.add("refrigerant");
      if (!p.hasElectricity) skipped.add("electricity");
      if (!p.hasDistrictHeat) skipped.add("district_heat");
      if (!p.scope3?.cat6) skipped.add("air_travel");
      if (!p.scope3?.cat7) skipped.add("commuting");
      if (!p.scope3?.cat5) skipped.add("waste");
      if (!p.scope3?.cat1) skipped.add("purchased_goods");
      if (skipped.size > 0) {
        setSkippedKeys(skipped);
        setPlannerBanner(true);
      }
    } catch {
      // ignore malformed data
    }
  }, []);
  useEffect(() => {
    if (!requestedProject || initializedProject.current === requestedProject) return;
    const selected = projects?.find(p => p.id === requestedProject);
    if (!selected) return;
    initializedProject.current = requestedProject;
    setProjectId(selected.id);
    setCountry(selected.country || "");
    setSubLocation({ stateProvince: selected.stateProvince, gridSubregion: selected.gridSubregion });
    setAnswers({});
    setMatchedFactors({});
    setCreatedCount(0);
    setStep(0);
  }, [requestedProject, projects]);

  // On projectId change: check for PDF-extracted prefill data stored by the import page
  useEffect(() => {
    if (!projectId || (!country && !projects)) return;
    const raw = sessionStorage.getItem(`headwaters.pdf_prefill.${projectId}`);
    if (!raw) return;
    try {
      const prefilled: Array<{ scopeCategory: string; activityData: number; activityUnit?: string; description?: string }> = JSON.parse(raw);
      sessionStorage.removeItem(`headwaters.pdf_prefill.${projectId}`);
      const newAnswers: Record<string, string> = {};
      for (const scopeStep of SCOPE_STEPS) {
        for (const q of scopeStep.questions) {
          const value = prefillQuestionQuantity(questionForCountry(q, country || projects?.find(p => p.id === projectId)?.country), prefilled);
          if (value !== null) newAnswers[q.key] = value;
        }
      }
      if (Object.keys(newAnswers).length > 0) {
        setAnswers(prev => ({ ...prev, ...newAnswers }));
        setPrefillBanner(true);
      }
    } catch {
      // ignore malformed data
    }
  }, [projectId, country, projects]);
  const [savingScope, setSavingScope] = useState(false);
  const [createdCount, setCreatedCount] = useState(0);

  // "What you'll need" collapsible state per scope
  const [needsOpen, setNeedsOpen] = useState(true);
  // "Where to find this" expanded per question key
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});

  // Matched factors: keyed by question scopeCategory
  const [matchedFactors, setMatchedFactors] = useState<Record<string, BestMatchResult>>({});
  const [loadingFactors, setLoadingFactors] = useState(false);

  const isBusiness = user?.userType === "business";
  const activeProject = projects?.find(p => p.id === projectId);
  const activeCountry = country || activeProject?.country || "";
  // The saved boundary right-sizes collection: once any decision exists, guided
  // asks only for what the boundary has not ruled out. With no decisions yet,
  // fall back to the data planner's localStorage handoff.
  const boundary = (activeProject?.inventoryBoundary ?? null) as InventoryBoundary | null;
  const useBoundary = boundaryHasDecisions(boundary);
  const scopeSteps = SCOPE_STEPS.map(s => ({ ...s, questions: s.questions.map(q => questionForCountry(q, activeCountry)) }));
  const currentScope = scopeSteps.find((s) => s.scope === step);

  const totalSteps = 4; // setup + 3 scopes
  const progressPct = Math.round((step / totalSteps) * 100);

  // Boundary first (what you have not ruled out), planner prefill as fallback.
  const getVisibleQuestions = (scopeStep: typeof SCOPE_STEPS[number]) =>
    scopeStep.questions.filter((q) =>
      useBoundary
        ? guidedCategoryInScope(boundary, scopeStep.scope, q.scopeCategory)
        : !skippedKeys.has(q.key));

  // Returns the next scope number (1–3) that has visible questions, or 4 (done) if none
  const nextScopeWithQuestions = (fromScope: number): number => {
    for (let s = fromScope + 1; s <= 3; s++) {
      const step = SCOPE_STEPS.find((ss) => ss.scope === s);
      if (step && getVisibleQuestions(step).length > 0) return s;
    }
    return 4;
  };

  const setAnswer = (key: string, value: string) =>
    setAnswers((prev) => ({ ...prev, [key]: value }));

  const toggleHint = (key: string) =>
    setHintOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  const changeCountry = (nextCountry: string) => {
    setAnswers(previous => Object.fromEntries(Object.entries(previous).map(([key, value]) => {
      const original = SCOPE_STEPS.flatMap(s => s.questions).find(q => q.key === key);
      if (!original || value === "" || !Number.isFinite(Number(value))) return [key, value];
      return [key, String(convertActivity(Number(value), questionForCountry(original, activeCountry).unit, questionForCountry(original, nextCountry).unit))];
    })));
    if (Object.keys(answers).length) toast({ title: "Draft quantities converted", description: "Only these draft answers changed units. Saved entries remain unchanged." });
    setMatchedFactors({});
    setSubLocation({});
    setCountry(nextCountry);
  };

  // Get country from an existing project
  const getProjectCountry = (pid: string) => {
    const proj = projects?.find((p) => p.id === pid);
    return proj?.country || "";
  };

  // Fetch best-match factors for a scope step
  const fetchBestMatchFactors = async (scopeNum: number, projectCountry: string, forProjectId: string = projectId) => {
    const scopeStep = SCOPE_STEPS.find((s) => s.scope === scopeNum);
    if (!scopeStep || !projectCountry) return;

    setLoadingFactors(true);
    const results: Record<string, BestMatchResult> = {};
    try {
      for (const q of scopeStep.questions) {
        try {
          const res = await fetch(
            `/api/emission-factors/best-match?${factorSearchQuery(q, projectCountry, forProjectId || undefined)}`
          );
          if (res.ok) {
            const data = await res.json();
            results[q.key] = data;
          }
        } catch {
          // ignore per-question failures
        }
      }
      setMatchedFactors(results);
    } finally {
      setLoadingFactors(false);
    }
  };

  const quickCreateProject = async () => {
    if (!newName.trim()) {
      toast({ title: "Please enter a name", variant: "destructive" });
      return;
    }
    if (!country) {
      toast({ title: "Please select a country", description: "We use this to match the most accurate emission factors for your location.", variant: "destructive" });
      return;
    }
    setCreatingProject(true);
    try {
      const year = new Date().getFullYear();
      const period = { start: `${year}-01-01`, end: `${year}-12-31` };

      let clientId = isBusiness ? user?.companyClientId : undefined;
      if (!clientId) {
        const clientRes = await apiRequest("POST", "/api/clients", {
          name: newName.trim(),
          country: country || undefined,
        });
        const client = await clientRes.json();
        clientId = client.id;
      }

      const projectRes = await apiRequest("POST", "/api/projects", {
        clientId,
        name: isBusiness ? `${newName.trim()} ${year}` : `${newName.trim()} — ${year}`,
        reportingPeriodStart: period.start,
        reportingPeriodEnd: period.end,
        baselineYear: String(year),
        country: country || undefined,
        stateProvince: subLocation.stateProvince || undefined,
        gridSubregion: subLocation.gridSubregion || undefined,
      });
      const project = await projectRes.json();
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      setProjectId(project.id);
      toast({ title: "Created", description: "Your project is ready. Let's add some data." });
      setNeedsOpen(true);
      const firstScope = nextScopeWithQuestions(0) as 1 | 2 | 3 | 4;
      if (firstScope <= 3) {
        await fetchBestMatchFactors(firstScope as 1 | 2 | 3, country, project.id);
        setStep(firstScope);
      } else {
        setStep(4);
      }
    } catch (err: any) {
      toast({ title: "Couldn't create project", description: err.message, variant: "destructive" });
    } finally {
      setCreatingProject(false);
    }
  };

  const startWithExisting = async () => {
    if (!projectId) {
      toast({ title: "Please choose a project", variant: "destructive" });
      return;
    }
    const projCountry = country || getProjectCountry(projectId);
    if (projCountry && projCountry !== country) setCountry(projCountry);

    // Patch project country if user set one
    if (country) {
      try {
        await apiRequest("PATCH", `/api/projects/${projectId}`, {
          country, stateProvince: subLocation.stateProvince || null, gridSubregion: subLocation.gridSubregion || null,
        });
        queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      } catch {
        // non-fatal
      }
    }

    setNeedsOpen(true);
    const firstScope = nextScopeWithQuestions(0);
    if (firstScope <= 3) {
      await fetchBestMatchFactors(firstScope as 1 | 2 | 3, projCountry);
      setStep(firstScope);
    } else {
      setStep(4);
    }
  };

  const saveScopeAndContinue = async () => {
    if (!currentScope) return;
    const visibleQuestions = getVisibleQuestions(currentScope);
    const toCreate = visibleQuestions.filter((q) => {
      const v = answers[q.key];
      return v !== undefined && v !== "" && Number(v) > 0;
    });

    setSavingScope(true);
    let created = 0;
    try {
      for (const q of toCreate) {
        const matched = matchedFactors[q.key];
        const payload: Record<string, unknown> = {
          projectId,
          scope: currentScope.scope,
          scopeCategory: q.scopeCategory,
          description: q.description,
          activityData: Number(answers[q.key]),
          activityUnit: q.unit,
          dataQuality: "estimated",
          notes: "Added via Guided Setup",
        };

        if (matched?.factor) {
          payload.emissionFactorId = matched.factor.id;
        } else {
          payload.customEmissionFactor = q.defaultFactor;
          payload.customFactorSource = factorSourceForQuestion(q, SCOPE_STEPS.flatMap(s => s.questions).find(original => original.key === q.key)!);
        }

        await apiRequest("POST", "/api/emission-entries", payload);
        created++;
      }
      setCreatedCount((c) => c + created);
      if (created > 0) {
        queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
        queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "entries"] });
        queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "verification"] }); queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "data-quality"] });
      }
      if (currentScope.scope < 3) {
        const projCountry = country || getProjectCountry(projectId);
        const next = nextScopeWithQuestions(currentScope.scope);
        if (next <= 3) {
          setNeedsOpen(true);
          await fetchBestMatchFactors(next as 1 | 2 | 3, projCountry);
          setStep(next);
        } else {
          setStep(4);
        }
      } else {
        setStep(4);
      }
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err.message, variant: "destructive" });
    } finally {
      setSavingScope(false);
    }
  };

  const goBack = () => {
    setStep((s) => {
      if (s <= 1) return 0;
      // Skip back over any scopes that have no visible questions
      for (let prev = s - 1; prev >= 1; prev--) {
        const scopeStep = SCOPE_STEPS.find((ss) => ss.scope === prev);
        if (scopeStep && getVisibleQuestions(scopeStep).length > 0) return prev;
      }
      return 0;
    });
  };

  const countryName = COUNTRY_LIST.find(c => c.code === activeCountry)?.name;
  const selectionState = projectSelectionState(requestedProject, projects, projectsFailed ? "error" : projectsPending ? "loading" : "success");
  if (projectsFailed || ["loading", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={projectsFailed ? "error" : selectionState as "loading" | "unavailable"} retry={() => void retryProjects()} /></div>;
  if (!canWrite) return <div className="space-y-3 p-4 md:p-8"><p role="alert">Read-only access: an editor or admin can add guided entries. You can still inspect this inventory.</p>{projectId && <Link href={workflowLinks(projectId).project}><Button variant="outline">View inventory workspace</Button></Link>}</div>;

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[820px] mx-auto">
      <div>
        <div className="flex items-center gap-2">
          <Compass className="h-6 w-6 text-primary" />
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-guided-title">
            Guided Setup
          </h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          We'll ask simple questions and build your emissions inventory for you — no jargon required.
        </p>
      </div>

      {projects?.find(p => p.id === projectId) && <InventoryProjectNav project={projects.find(p => p.id === projectId)!} />}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Step {Math.min(step + 1, totalSteps + 1)} of {totalSteps + 1}
          </span>
          <span>{createdCount} entries added</span>
        </div>
        <Progress value={progressPct} className="h-2" />
      </div>

      {/* Step 0: Setup */}
      {step === 0 && (
        <Card data-testid="step-setup">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              First, what are you tracking?
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {projects && projects.length > 0 && (
              <div className="space-y-2">
                <Label>Use an existing project</Label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Select value={projectId} onValueChange={(v) => {
                    setProjectId(v);
                    setAnswers({});
                    setMatchedFactors({});
                    const pc = getProjectCountry(v);
                    setCountry(pc);
                    const chosen = projects?.find((p) => p.id === v);
                    setSubLocation({ stateProvince: chosen?.stateProvince, gridSubregion: chosen?.gridSubregion });
                  }}>
                    <SelectTrigger data-testid="select-guided-project">
                      <SelectValue placeholder="Choose a project…" />
                    </SelectTrigger>
                    <SelectContent>
                      {projects.map((p) => {
                        const client = clients?.find((c) => c.id === p.clientId);
                        return (
                          <SelectItem key={p.id} value={p.id}>
                            {client ? `${client.name} — ${p.name}` : p.name}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <Button onClick={startWithExisting} disabled={!projectId} data-testid="button-use-existing">
                    Continue <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-card px-2 text-xs text-muted-foreground">or start fresh</span>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="new-name">
                {isBusiness ? "What's your company or project called?" : "What's the business or project called?"}
              </Label>
              <Input
                id="new-name"
                placeholder={isBusiness ? "e.g. Greenfield Bakeries" : "e.g. Acme Corp — FY2026"}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                data-testid="input-new-project-name"
              />
              <p className="text-xs text-muted-foreground">
                We'll set up a reporting year ({new Date().getFullYear()}) automatically. You can change
                it later.
              </p>
            </div>

            {/* Country picker */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                Where is this business based?
              </Label>
              <ProjectLocationFields
                value={{ country, ...subLocation }}
                onChange={(next) => {
                  if ((next.country || "") !== country) changeCountry(next.country || "");
                  else { setSubLocation({ stateProvince: next.stateProvince, gridSubregion: next.gridSubregion }); setMatchedFactors({}); }
                }}
                compact
              />
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Globe className="h-3 w-3" />
                Used to match location-specific emission factors — you can update this later.
              </p>
            </div>

            <Button onClick={quickCreateProject} disabled={creatingProject} data-testid="button-create-project">
              {creatingProject ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Setting up…
                </>
              ) : (
                <>
                  Create & start <ArrowRight className="h-4 w-4 ml-1" />
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Steps 1–3: Scopes */}
      {currentScope && (
        <div className="space-y-4" data-testid={`step-scope-${currentScope.scope}`}>
          {/* Boundary banner — collection is right-sized from the saved boundary */}
          {useBoundary && boundaryBanner && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="guided-boundary-banner">
              <ListChecks className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
              <div className="flex-1">
                <span className="font-medium text-foreground">Showing the scopes and categories your boundary marks in scope.</span>
                <span className="text-muted-foreground ml-1">Anything you marked not relevant or excluded is skipped here.</span>
                {projectId && <Link href={workflowLinks(projectId).boundary} className="ml-1 font-medium text-primary underline underline-offset-2" data-testid="guided-boundary-edit">Edit the boundary</Link>}
              </div>
              <button
                type="button"
                onClick={() => setBoundaryBanner(false)}
                className="text-muted-foreground hover:text-foreground ml-1 shrink-0"
                aria-label="Dismiss"
              >×</button>
            </div>
          )}

          {/* Planner prefill banner — shown when questions are pre-filtered from Data Collection Planner */}
          {!useBoundary && plannerBanner && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="guided-planner-banner">
              <ListChecks className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
              <div className="flex-1">
                <span className="font-medium text-foreground">Showing only what you said applies to your business.</span>
                <span className="text-muted-foreground ml-1">Questions for categories you deselected in the Data Collection Planner have been skipped — you can still add them manually later.</span>
              </div>
              <button
                type="button"
                onClick={() => setPlannerBanner(false)}
                className="text-muted-foreground hover:text-foreground ml-1 shrink-0"
                aria-label="Dismiss"
              >×</button>
            </div>
          )}

          {/* Prefill banner — shown when returning from PDF bill scan */}
          {prefillBanner && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="guided-prefill-banner">
              <ScanLine className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
              <div className="flex-1">
                <span className="font-medium text-foreground">Values pre-filled from your scanned bill.</span>
                <span className="text-muted-foreground ml-1">Review and adjust before saving — these are the figures extracted from your document.</span>
              </div>
              <button
                type="button"
                onClick={() => setPrefillBanner(false)}
                className="text-muted-foreground hover:text-foreground ml-1 shrink-0"
                aria-label="Dismiss"
              >×</button>
            </div>
          )}

          {/* "What you'll need" collapsible */}
          <Collapsible open={needsOpen} onOpenChange={setNeedsOpen}>
            <CollapsibleTrigger asChild>
              <button className="w-full flex items-center justify-between rounded-lg border bg-muted/40 px-4 py-3 text-sm hover:bg-muted/60 transition-colors" data-testid={`button-needs-toggle-${currentScope.scope}`}>
                <span className="flex items-center gap-2 font-medium">
                  <BookOpen className="h-4 w-4 text-primary" />
                  What to have ready for this step
                </span>
                {needsOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="rounded-b-lg border border-t-0 bg-muted/20 px-4 py-3 space-y-2">
                {currentScope.documentsNeeded.map((doc, i) => (
                  <div key={i} className="flex gap-2 text-sm">
                    <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <div>
                      <span className="font-medium">{doc.label}</span>
                      <span className="text-muted-foreground"> — {countryUnitText(doc.example, activeCountry)}</span>
                    </div>
                  </div>
                ))}
                {countryName && (
                  <div className="flex items-center gap-2 pt-1 border-t text-xs text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                    Using location-matched factors for <strong className="text-foreground">{countryName}</strong>
                    {loadingFactors && <Loader2 className="h-3 w-3 animate-spin" />}
                  </div>
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-primary">
                  <currentScope.icon className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">{currentScope.title}</CardTitle>
                  <Badge variant="secondary" className="text-[10px] mt-1">
                    Scope {currentScope.scope}
                  </Badge>
                </div>
              </div>
              <p className="text-sm text-muted-foreground pt-2">{currentScope.intro}</p>
            </CardHeader>
            <CardContent className="space-y-5">
              {getVisibleQuestions(currentScope).map((q) => {
                const matched = matchedFactors[q.key];
                const hintExpanded = hintOpen[q.key];
                return (
                  <div key={q.key} className="space-y-1.5 border-b pb-4 last:border-b-0 last:pb-0">
                    <Label htmlFor={q.key} className="text-sm font-medium">
                      {q.prompt}
                    </Label>
                    <p className="text-xs text-muted-foreground">{q.helper}</p>

                    {/* "Where to find this" inline hint */}
                    <button
                      type="button"
                      onClick={() => toggleHint(q.key)}
                      className="flex items-center gap-1 text-xs text-primary hover:underline"
                      data-testid={`button-hint-${q.key}`}
                    >
                      <Info className="h-3 w-3" />
                      {hintExpanded ? "Hide hint" : "Where to find this"}
                    </button>
                    {hintExpanded && (
                      <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid={`hint-${q.key}`}>
                        <ActivityInputGuidance question={q} scope={currentScope.scope} factor={matched?.factor} />
                      </div>
                    )}

                    <div className="flex items-center gap-2 max-w-sm">
                      <Input
                        id={q.key}
                        className="min-w-0"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={answers[q.key] || ""}
                        onChange={(e) => setAnswer(q.key, e.target.value)}
                        data-testid={`input-${q.key}`}
                      />
                      <span className="text-sm text-muted-foreground w-36 shrink-0 whitespace-normal">
                        {q.unitLabel}
                      </span>
                    </div>
                    <ActivityConversion quantity={Number(answers[q.key] || 1)} unit={q.unit} factorUnit={matched?.factor?.unit || q.unit} />
                    {!matched?.factor && <p className="text-xs text-muted-foreground">Guided estimate: {q.defaultFactor.toPrecision(6)} kgCO2e/{q.unit}. A compatible, activity-specific published factor has not been confirmed; review this estimate before reporting.</p>}

                    {/* Bill scan shortcut */}
                    {q.isBillScannable && projectId && (
                      <button
                        type="button"
                        onClick={() => navigate(`/import?project=${projectId}&mode=pdf&returnTo=guided`)}
                        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors mt-0.5"
                        data-testid={`button-scan-bill-${q.key}`}
                      >
                        <ScanLine className="h-3.5 w-3.5" />
                        Scan a bill instead
                      </button>
                    )}

                    {/* Location-matched factor callout */}
                    {matched?.factor && (
                      <div className="flex items-start gap-1.5 rounded-md bg-primary/5 border border-primary/20 px-2.5 py-1.5 text-xs" data-testid={`factor-match-${q.key}`}>
                        <MapPin className="h-3 w-3 text-primary mt-0.5 shrink-0" />
                        <div>
                          <span className="font-medium text-foreground">
                            Using {matched.matchType === "country" ? countryName : matched.matchType === "regional" ? "regional" : "global"} factor
                          </span>
                          {" — "}
                          <span className="text-muted-foreground">
                            {matched.factor.activityType}: {matched.factor.co2eFactor} kgCO2e/{activityDenominator(matched.factor.unit)} ({matched.factor.source} {matched.factor.sourceYear})
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex items-center justify-between gap-2 pt-2">
                <Button variant="ghost" onClick={goBack} data-testid="button-back">
                  <ArrowLeft className="h-4 w-4 mr-1" /> Back
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openAssistant(`Help me with Scope ${currentScope.scope} data`)}
                    data-testid="button-guided-help"
                  >
                    <HelpCircle className="h-4 w-4 mr-1" /> Need help?
                  </Button>
                  <Button
                    onClick={saveScopeAndContinue}
                    disabled={savingScope}
                    data-testid="button-scope-continue"
                  >
                    {savingScope ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…
                      </>
                    ) : currentScope.scope < 3 ? (
                      <>
                        Save &amp; next <ArrowRight className="h-4 w-4 ml-1" />
                      </>
                    ) : (
                      <>
                        Save &amp; finish <CheckCircle2 className="h-4 w-4 ml-1" />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 4: Done */}
      {step === 4 && (
        <Card data-testid="step-done">
          <CardContent className="flex flex-col items-center text-center py-10 gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <PartyPopper className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-xl font-bold">Next, review your inventory</h2>
              <p className="text-sm text-muted-foreground mt-1 max-w-md">
                You added <span className="font-semibold text-foreground">{createdCount}</span>{" "}
                emission {createdCount === 1 ? "entry" : "entries"}. They're estimates to get you
                started — review and refine them anytime.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {projectId && <Button onClick={() => navigate(workflowLinks(projectId).review)} data-testid="review-guided-results">Review saved results <ArrowRight className="h-4 w-4 ml-1" /></Button>}
              <Button variant="outline" onClick={() => navigate("/")} data-testid="button-go-dashboard">
                View dashboard <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
              {projectId && (
                <Button variant="outline" onClick={() => navigate(`/projects/${projectId}`)} data-testid="button-go-project">
                  Open project
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => {
                  setAnswers({});
                  setCreatedCount(0);
                  setStep(0);
                  setProjectId("");
                  setNewName("");
                  setCountry("");
                  setSubLocation({});
                  setMatchedFactors({});
                  setHintOpen({});
                }}
                data-testid="button-restart-guided"
              >
                Start another
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
