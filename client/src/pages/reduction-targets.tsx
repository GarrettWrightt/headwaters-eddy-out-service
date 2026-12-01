import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatEmissions, formatEmissionsShort } from "@/lib/utils";
import {
  Target,
  Plus,
  Trash2,
  TrendingDown,
  BarChart3,
  Lightbulb,
  ArrowRight,
  Calculator,
  Activity,
  Layers,
  FolderKanban,
  MapPin,
  Clock,
  Wrench,
  Leaf,
  Gauge,
} from "lucide-react";
import { Link, useSearch } from "wouter";
import { InventoryProjectNav, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState } from "@/lib/inventory-workflow";
import {
  generateFeasibilityAssessment,
  type FeasibilityTier,
} from "@/lib/feasibility";
import type { Client } from "@shared/schema";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  LineChart,
  Line,
} from "recharts";
import type { Project, EmissionEntry, ReductionTarget } from "@shared/schema";

type ScenarioAdjustment = {
  label: string;
  scope: number;
  reductionPct: number;
};

const TIER_STYLES: Record<FeasibilityTier, string> = {
  "Quick win": "bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20",
  Moderate: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
  Strategic: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20",
};

const DEFAULT_SCENARIOS: ScenarioAdjustment[] = [
  { label: "Switch to 100% renewable electricity", scope: 2, reductionPct: 80 },
  { label: "Reduce business travel 50%", scope: 3, reductionPct: 15 },
  { label: "Electrify vehicle fleet", scope: 1, reductionPct: 40 },
  { label: "Improve energy efficiency 20%", scope: 1, reductionPct: 20 },
  { label: "Source low-carbon materials", scope: 3, reductionPct: 10 },
];

export default function ReductionTargets() {
  const search = useSearch();
  const [selectedProject, setSelectedProject] = useState<string>(() => new URLSearchParams(search).get("project") || "");
  const [showAddTarget, setShowAddTarget] = useState(false);
  const [targetYear, setTargetYear] = useState("2030");
  const [targetReductionPct, setTargetReductionPct] = useState(42);
  const [activeScenarios, setActiveScenarios] = useState<Set<number>>(new Set());
  const [customScenarios, setCustomScenarios] = useState<ScenarioAdjustment[]>([]);
  useEffect(() => { setSelectedProject(new URLSearchParams(search).get("project") || ""); }, [search]);
  useEffect(() => { setActiveScenarios(new Set()); setCustomScenarios([]); setShowAddTarget(false); }, [selectedProject]);
  const { toast } = useToast();
  const { canWrite } = useAuth();

  const { data: projects, isLoading: loadingProjects, isError: projectsFailed, refetch: retryProjects } = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const { data: entries, isPending: loadingEntries, isError: entriesFailed, refetch: retryEntries } = useQuery<EmissionEntry[]>({ queryKey: ["/api/emission-entries"] });
  const { data: clients } = useQuery<Client[]>({ queryKey: ["/api/clients"] });
  const { data: targets, isLoading: loadingTargets, isError: targetsFailed, refetch: retryTargets } = useQuery<ReductionTarget[]>({
    queryKey: ["/api/reduction-targets"],
  });

  const createTargetMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/reduction-targets", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reduction-targets"] });
      setShowAddTarget(false);
      toast({ title: "Target Created", description: "Reduction target has been set." });
    },
  });

  const deleteTargetMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/reduction-targets/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reduction-targets"] });
      toast({ title: "Target Deleted" });
    },
  });

  const project = projects?.find(p => p.id === selectedProject);
  const projectEntries = entries?.filter(e => e.projectId === selectedProject) || [];
  const currentTotal = projectEntries.reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope1Total = projectEntries.filter(e => e.scope === 1).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope2Total = projectEntries.filter(e => e.scope === 2).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope3Total = projectEntries.filter(e => e.scope === 3).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);

  const projectTargets = targets?.filter(t => t.projectId === selectedProject) || [];

  const projectClient = clients?.find(c => c.id === project?.clientId);
  const projectLocation = project?.country || projectClient?.country || "";
  const assessment = useMemo(
    () => generateFeasibilityAssessment(projectEntries, projectLocation),
    [projectEntries, projectLocation],
  );

  const allScenarios = [...DEFAULT_SCENARIOS, ...customScenarios];
  const scenarioImpact = allScenarios.reduce((total, scenario, idx) => {
    if (!activeScenarios.has(idx)) return total;
    const scopeTotal = scenario.scope === 1 ? scope1Total : scenario.scope === 2 ? scope2Total : scope3Total;
    return total + (scopeTotal * scenario.reductionPct / 100);
  }, 0);

  const projectedTotal = Math.max(0, currentTotal - scenarioImpact);
  const projectedReduction = currentTotal > 0 ? ((scenarioImpact / currentTotal) * 100) : 0;

  const baselineYear = project?.baselineYear || project?.reportingPeriodStart?.slice(0, 4) || "2024";
  const targetYearNum = parseInt(targetYear);
  const baselineYearNum = parseInt(baselineYear);
  const yearSpan = targetYearNum - baselineYearNum;

  const projectionData = Array.from({ length: Math.max(yearSpan + 1, 2) }, (_, i) => {
    const year = baselineYearNum + i;
    const linearTarget = currentTotal * (1 - (targetReductionPct / 100) * (i / yearSpan));
    const withScenarios = currentTotal - (scenarioImpact * Math.min(1, i / Math.max(yearSpan * 0.5, 1)));
    return {
      year: String(year),
      baseline: currentTotal,
      target: Math.max(0, linearTarget),
      projected: Math.max(0, withScenarios),
    };
  });

  const handleAddTarget = () => {
    if (!selectedProject) return;
    createTargetMutation.mutate({
      projectId: selectedProject,
      targetYear,
      baselineYear,
      baselineEmissions: currentTotal,
      targetReductionPct,
      targetAbsoluteKg: currentTotal * (1 - targetReductionPct / 100),
      methodology: "Absolute reduction",
      notes: `Target: ${targetReductionPct}% reduction by ${targetYear} from ${baselineYear} baseline of ${formatEmissionsShort(currentTotal)}`,
    });
  };

  const toggleScenario = (idx: number) => {
    setActiveScenarios(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const currentEmissionsFormatted = formatEmissions(currentTotal);
  const scenarioReductionFormatted = formatEmissions(scenarioImpact);
  const projectedTotalFormatted = formatEmissions(projectedTotal);
  const selectionState = projectSelectionState(selectedProject, projects, projectsFailed ? "error" : loadingProjects ? "loading" : "success");
  if (projectsFailed || ["loading", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={projectsFailed ? "error" : selectionState as "loading" | "unavailable"} retry={() => void retryProjects()} /></div>;
  if (selectedProject && (loadingEntries || entriesFailed || loadingTargets || targetsFailed)) return <div className="space-y-3 p-4 md:p-8"><p role={entriesFailed || targetsFailed ? "alert" : "status"}>{entriesFailed || targetsFailed ? "Planning data could not be loaded. Saved emissions and targets have not changed." : "Loading this project's emissions and saved targets."}</p>{(entriesFailed || targetsFailed) && <Button onClick={() => { void retryEntries(); void retryTargets(); }}>Retry planning data</Button>}</div>;

  return (
    <div className="p-4 md:p-8 space-y-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-targets-title">Reduction Targets & Scenarios</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Set emission reduction targets and model "what-if" scenarios
          </p>
          {selectedProject && (
            <a href={`/projects/${selectedProject}/reduction-plan`} className="mt-2 inline-block text-sm text-primary underline-offset-2 hover:underline" data-testid="link-reduction-plan">
              Build a costed reduction plan for this project
            </a>
          )}
        </div>
        <Badge variant="outline">Illustrative planning</Badge>
      </div>
      {project && <InventoryProjectNav project={project} />}

      <Select value={selectedProject} onValueChange={setSelectedProject}>
        <SelectTrigger className="w-80" data-testid="select-target-project">
          <SelectValue placeholder="Select a project..." />
        </SelectTrigger>
        <SelectContent>
          {projects?.map((p) => (
            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {!selectedProject ? (
        <Card>
          <CardContent className="p-8 text-center">
            {!projects?.length && !loadingProjects ? (
              <>
                <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center mx-auto mb-4">
                  <FolderKanban className="h-7 w-7 text-muted-foreground opacity-40" />
                </div>
                <h3 className="text-base font-medium mb-1" data-testid="text-targets-no-projects">No projects yet</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Create a project and add emission entries before setting reduction targets.
                </p>
                <Link href="/projects">
                  <Button data-testid="button-targets-go-projects">
                    Go to Projects <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Target className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-muted-foreground">Select a project to set reduction targets and model scenarios</p>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="h-8 w-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                    <Activity className="h-4 w-4 text-blue-500" />
                  </div>
                  <div className="text-xs text-muted-foreground">Current Emissions</div>
                </div>
                <div className="text-2xl font-bold" data-testid="text-current-emissions">{currentEmissionsFormatted.value}</div>
                <div className="text-xs text-muted-foreground">{currentEmissionsFormatted.unit}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="h-8 w-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                    <TrendingDown className="h-4 w-4 text-green-500" />
                  </div>
                  <div className="text-xs text-muted-foreground">Scenario Reduction</div>
                </div>
                <div className="text-2xl font-bold text-green-600" data-testid="text-scenario-reduction">-{scenarioReductionFormatted.value}</div>
                <div className="text-xs text-muted-foreground">{scenarioReductionFormatted.unit} ({projectedReduction.toFixed(1)}%)</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="h-8 w-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
                    <BarChart3 className="h-4 w-4 text-purple-500" />
                  </div>
                  <div className="text-xs text-muted-foreground">Projected Total</div>
                </div>
                <div className="text-2xl font-bold" data-testid="text-projected-total">{projectedTotalFormatted.value}</div>
                <div className="text-xs text-muted-foreground">{projectedTotalFormatted.unit} after scenarios</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="h-8 w-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
                    <Layers className="h-4 w-4 text-orange-500" />
                  </div>
                  <div className="text-xs text-muted-foreground">Active Scenarios</div>
                </div>
                <div className="text-2xl font-bold" data-testid="text-active-scenarios">{activeScenarios.size}</div>
                <div className="text-xs text-muted-foreground">of {allScenarios.length} available</div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <TrendingDown className="h-4 w-4" /> Emission Projection
                </CardTitle>
              </CardHeader>
              <CardContent>
                {currentTotal === 0 ? (
                  <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                    Add emission entries to see projections
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={projectionData} margin={{ left: 0, right: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="year" fontSize={11} stroke="hsl(var(--muted-foreground))" />
                        <YAxis fontSize={11} tickFormatter={(val: number) => formatEmissions(val).value} stroke="hsl(var(--muted-foreground))" />
                        <Tooltip
                          formatter={(value: number) => [formatEmissionsShort(value), ""]}
                          contentStyle={{
                            background: "hsl(var(--card))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: "6px",
                            fontSize: "12px",
                          }}
                        />
                        <Line type="monotone" dataKey="baseline" stroke="hsl(var(--muted-foreground))" strokeDasharray="5 5" dot={false} name="Baseline" />
                        <Line type="monotone" dataKey="target" stroke="hsl(var(--destructive))" strokeWidth={2} dot={false} name="Target Path" />
                        <Line type="monotone" dataKey="projected" stroke="hsl(var(--primary))" strokeWidth={2} name="With Scenarios" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-1">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Target className="h-4 w-4" /> Reduction Targets
                </CardTitle>
                {canWrite && <Button variant="outline" size="sm" onClick={() => setShowAddTarget(!showAddTarget)} data-testid="button-add-target">
                  <Plus className="h-3 w-3 mr-1" /> Add Target
                </Button>}
              </CardHeader>
              <CardContent className="space-y-3">
                {showAddTarget && (
                  <div className="p-3 border rounded-md space-y-3 bg-muted/30">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-medium">Target Year</label>
                        <Input
                          value={targetYear}
                          onChange={(e) => setTargetYear(e.target.value)}
                          placeholder="2030"
                          data-testid="input-target-year"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Baseline Year</label>
                        <Input value={baselineYear} disabled />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-medium">Reduction Target: {targetReductionPct}%</label>
                      <Slider
                        value={[targetReductionPct]}
                        onValueChange={([v]) => setTargetReductionPct(v)}
                        min={5}
                        max={100}
                        step={1}
                        className="mt-2"
                        data-testid="slider-reduction-pct"
                      />
                      <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                        <span>5%</span>
                        <span>SBTi 1.5°C: ~42%</span>
                        <span>Net Zero: 90%+</span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={handleAddTarget} disabled={createTargetMutation.isPending} data-testid="button-save-target">
                        Save Target
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setShowAddTarget(false)}>Cancel</Button>
                    </div>
                  </div>
                )}

                {projectTargets.length === 0 && !showAddTarget ? (
                  <p className="text-sm text-muted-foreground text-center py-4">No reduction targets set yet.</p>
                ) : (
                  projectTargets.map((t) => {
                    const progress = currentTotal > 0 && t.baselineEmissions > 0
                      ? Math.min(100, Math.max(0, ((t.baselineEmissions - currentTotal) / (t.baselineEmissions * t.targetReductionPct / 100)) * 100))
                      : 0;
                    return (
                      <div key={t.id} className="p-3 border rounded-md space-y-2" data-testid={`target-${t.id}`}>
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-sm font-medium">{t.targetReductionPct}% by {t.targetYear}</span>
                            <span className="text-xs text-muted-foreground ml-2">from {t.baselineYear}</span>
                          </div>
                          {canWrite && <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteTargetMutation.mutate(t.id)}
                            data-testid={`button-delete-target-${t.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>}
                        </div>
                        <Progress value={progress} className="h-2" />
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Progress: {progress.toFixed(0)}%</span>
                          <span>Target: {formatEmissionsShort(t.targetAbsoluteKg || 0)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Lightbulb className="h-4 w-4" /> What-If Scenario Modeling
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground mb-4">
                Toggle scenarios to see their projected impact on emissions. These are estimates based on typical reduction potentials.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {allScenarios.map((scenario, idx) => {
                  const scopeTotal = scenario.scope === 1 ? scope1Total : scenario.scope === 2 ? scope2Total : scope3Total;
                  const impact = scopeTotal * scenario.reductionPct / 100;
                  const isActive = activeScenarios.has(idx);
                  return (
                    <div
                      key={idx}
                      className={`p-3 border rounded-md cursor-pointer transition-colors ${
                        isActive ? "bg-primary/10 border-primary" : "hover:bg-muted/50"
                      }`}
                      onClick={() => toggleScenario(idx)}
                      data-testid={`scenario-${idx}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">{scenario.label}</span>
                        <Badge variant={isActive ? "default" : "outline"} className="text-[10px]">
                          Scope {scenario.scope}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between mt-1.5 text-xs text-muted-foreground">
                        <span>Reduction: {scenario.reductionPct}% of Scope {scenario.scope}</span>
                        <span className="font-medium text-green-600">-{formatEmissionsShort(impact)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeScenarios.size > 0 && (
                <div className="mt-4 p-3 rounded-md bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900">
                  <div className="flex items-center gap-2">
                    <Calculator className="h-4 w-4 text-green-600" />
                    <span className="text-sm font-medium text-green-700 dark:text-green-400">Combined Scenario Impact</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <span className="text-xs text-muted-foreground">Current</span>
                      <div className="font-medium">{formatEmissionsShort(currentTotal)}</div>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Reduction</span>
                      <div className="font-medium text-green-600">-{formatEmissionsShort(scenarioImpact)} ({projectedReduction.toFixed(1)}%)</div>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Projected</span>
                      <div className="font-medium">{formatEmissionsShort(projectedTotal)}</div>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card data-testid="card-feasibility">
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Lightbulb className="h-4 w-4" /> Reduction &amp; Planning Ideas
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!assessment.hasData ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  Add emission entries to this project to see tailored reduction ideas and a feasibility assessment.
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground mb-4">
                    A feasibility assessment based on this project's emissions profile and location. Estimated savings use
                    typical reduction potentials and your local electricity grid intensity — treat them as planning guidance,
                    not guarantees.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                    <div className="rounded-md border p-3" data-testid="feasibility-location">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                        <MapPin className="h-3.5 w-3.5" /> Location
                      </div>
                      <div className="text-sm font-medium">{assessment.grid.label}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {projectLocation
                          ? `Grid ~${assessment.grid.intensity.toFixed(2)} kgCO₂e/kWh`
                          : "Set the client's country for location-specific advice"}
                      </div>
                    </div>
                    <div className="rounded-md border p-3" data-testid="feasibility-grid-tier">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                        <Gauge className="h-3.5 w-3.5" /> Grid Carbon Intensity
                      </div>
                      <div className="text-sm font-medium capitalize">{assessment.grid.tier}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {assessment.grid.tier === "high"
                          ? "Electricity measures pay off most"
                          : assessment.grid.tier === "low"
                            ? "Focus on fuel & travel measures"
                            : "Balanced opportunity mix"}
                      </div>
                    </div>
                    <div className="rounded-md border p-3 bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-900" data-testid="feasibility-potential">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                        <TrendingDown className="h-3.5 w-3.5" /> Indicative Potential
                      </div>
                      <div className="text-sm font-medium text-green-700 dark:text-green-400">
                        -{formatEmissionsShort(assessment.totalPotentialKg)}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        up to {assessment.totalPotentialPct.toFixed(0)}% of this footprint
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {assessment.recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className="p-3.5 border rounded-md hover:bg-muted/30 transition-colors"
                        data-testid={`recommendation-${rec.id}`}
                      >
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="flex-1 min-w-[200px]">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium" data-testid={`recommendation-title-${rec.id}`}>{rec.title}</span>
                              <Badge variant="outline" className="text-[10px]">Scope {rec.scope}</Badge>
                              <Badge variant="outline" className={`text-[10px] ${TIER_STYLES[rec.feasibility]}`}>
                                {rec.feasibility}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground mt-1.5">{rec.description}</p>
                            {rec.locationNote && (
                              <p className="text-xs text-muted-foreground mt-1.5 flex items-start gap-1.5">
                                <MapPin className="h-3 w-3 mt-0.5 shrink-0 text-primary" />
                                <span>{rec.locationNote}</span>
                              </p>
                            )}
                            <div className="flex items-center gap-4 mt-2 text-[11px] text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Wrench className="h-3 w-3" /> {rec.effort} effort
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" /> {rec.timeframe}
                              </span>
                              <span className="flex items-center gap-1">
                                <Leaf className="h-3 w-3" /> {rec.reductionPct}% of {formatEmissionsShort(rec.applicableKg)}
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-semibold text-green-600" data-testid={`recommendation-impact-${rec.id}`}>
                              -{formatEmissionsShort(rec.impactKg)}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {rec.impactPctOfTotal.toFixed(1)}% of total
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
