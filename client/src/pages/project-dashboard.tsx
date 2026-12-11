import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ArrowDownRight, ArrowUpRight, Compass, FileText, Leaf, TrendingUp, Upload, CheckCircle2, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useInventorySetup } from "@/hooks/use-inventory-setup";
import { InventoryStepper, ProjectAccessNotice } from "@/components/inventory-workspace";
import { summarizeSetup, signoffReadiness, workflowLinks } from "@/lib/inventory-workflow";
import type { InventorySummary } from "@shared/disclosure";
import type { YoyComparison } from "@shared/yoy";
import type { Client, Project } from "@shared/schema";

type DisclosureResponse = { summary: InventorySummary; quality: { score: number | null; grade: string } };
type Plan = {
  scopeT: Record<number, number>;
  currentT: number;
  actions: Array<{ id: string }>;
  totals: { abatementT: number; annualNetCost: number; capex: number };
  gaps: Array<{ targetId: string; targetT: number; gapT: number; scope: number | null }>;
};
type CompareResponse = { comparison: YoyComparison | null };

const t = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 1 })}`;

export default function ProjectDashboard() {
  const { id = "" } = useParams<{ id: string }>();
  const projectQ = useQuery<Project>({ queryKey: ["/api/projects", id] });

  if (projectQ.isPending || projectQ.isError || !projectQ.data) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
        <ProjectAccessNotice state={projectQ.isError ? "error" : "loading"} retry={() => void projectQ.refetch()} />
      </div>
    );
  }
  return <DashboardBody project={projectQ.data} />;
}

function DashboardBody({ project }: { project: Project }) {
  const links = workflowLinks(project.id);
  const disclosureQ = useQuery<DisclosureResponse>({ queryKey: ["/api/projects", project.id, "disclosures"] });
  const planQ = useQuery<Plan>({ queryKey: [`/api/projects/${project.id}/reduction-plan`] });
  const compareQ = useQuery<CompareResponse>({ queryKey: [`/api/projects/${project.id}/comparison`] });
  const clientsQ = useQuery<Client[]>({ queryKey: ["/api/clients"] });
  const { steps } = useInventorySetup(project);
  const progress = summarizeSetup(steps);
  const readiness = signoffReadiness(steps);

  const summary = disclosureQ.data?.summary;
  const quality = disclosureQ.data?.quality;
  const plan = planQ.data;
  const yoy = compareQ.data?.comparison ?? null;
  const clientName = clientsQ.data?.find((c) => c.id === project.clientId)?.name;

  const total = summary?.totalMarketT ?? 0;
  const scope1 = summary?.scope1T ?? 0;
  const scope2 = summary?.scope2?.marketT ?? 0;
  const scope3 = summary?.scope3T ?? 0;
  const entryCount = summary?.entryCount ?? 0;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const period = `${String(project.reportingPeriodStart).slice(0, 10)} → ${String(project.reportingPeriodEnd).slice(0, 10)}`;
  const locked = !!project.lockedAt;

  const scopes = [
    { n: 1, label: "Direct", value: scope1, color: "bg-orange-500" },
    { n: 2, label: "Energy", value: scope2, color: "bg-sky-500" },
    { n: 3, label: "Value chain", value: scope3, color: "bg-emerald-500" },
  ];

  const intensity = summary?.intensity?.perRevenue
    ? { v: summary.intensity.perRevenue.market, unit: summary.intensity.perRevenue.unit }
    : summary?.intensity?.perEmployee
    ? { v: summary.intensity.perEmployee.market, unit: "tCO2e per employee" }
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" data-testid="page-project-dashboard">
      <InventoryStepper project={project} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-5 w-5 text-primary" />
          <div>
            <h1 className="text-xl font-semibold" data-testid="text-dashboard-title">{project.name}</h1>
            <p className="text-xs text-muted-foreground">
              {clientName ? `${clientName} · ` : ""}{period}
              {locked && <span className="ml-2 inline-flex items-center gap-1 text-primary"><Lock className="h-3 w-3" /> Signed off</span>}
            </p>
          </div>
        </div>
        <Link href={links.project}><Button variant="ghost" size="sm" className="gap-1" data-testid="link-dashboard-project"><ArrowLeft className="h-4 w-4" /> Back to project</Button></Link>
      </div>

      {entryCount === 0 ? (
        <Card data-testid="dashboard-empty">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <Compass className="h-10 w-10 text-primary" />
            <div>
              <p className="text-lg font-semibold">No data yet</p>
              <p className="text-sm text-muted-foreground">Upload a bill or walk through Scope 1 → 3. Your dashboard fills in as you go.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link href={links.walkthrough}><Button className="gap-1" data-testid="button-dashboard-start"><Compass className="h-4 w-4" /> Start the walkthrough</Button></Link>
              <Link href={links.walkthrough}><Button variant="outline" className="gap-1"><Upload className="h-4 w-4" /> Upload a document</Button></Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Headline number + the four reads that matter */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
            <Card className="bg-primary/5" data-testid="dashboard-total">
              <CardContent className="flex h-full flex-col justify-center p-5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Total footprint this year</p>
                <p className="mt-1 text-4xl font-bold tabular-nums" data-testid="dashboard-total-value">{t(total)} <span className="text-xl font-medium text-muted-foreground">tCO2e</span></p>
                <p className="text-xs text-muted-foreground">Market-based · {entryCount} {entryCount === 1 ? "entry" : "entries"}</p>
                {yoy && yoy.previousTotalT > 0 && (
                  <div className="mt-3 flex items-center gap-1.5 text-sm" data-testid="dashboard-yoy">
                    {yoy.deltaT <= 0 ? <ArrowDownRight className="h-4 w-4 text-emerald-600" /> : <ArrowUpRight className="h-4 w-4 text-red-500" />}
                    <span className={yoy.deltaT <= 0 ? "text-emerald-600" : "text-red-500"}>
                      {yoy.deltaT <= 0 ? "" : "+"}{t(yoy.deltaT)} tCO2e{yoy.deltaPct != null ? ` (${yoy.deltaPct >= 0 ? "+" : ""}${yoy.deltaPct.toFixed(1)}%)` : ""}
                    </span>
                    <span className="text-muted-foreground">vs last year</span>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <MiniStat label="Data quality" value={quality?.score != null ? `${quality.score.toFixed(1)}/5` : "—"} sub={quality?.grade ?? "Add data"} testid="dashboard-quality" />
              <MiniStat label="Readiness" value={`${progress.pct}%`} sub={`${progress.done} of ${progress.total} steps`} testid="dashboard-readiness" />
              <MiniStat label="Intensity" value={intensity ? t(intensity.v) : "—"} sub={intensity ? intensity.unit : "Add revenue or headcount"} testid="dashboard-intensity" />
            </div>
          </div>

          {/* Scope split */}
          <Card data-testid="dashboard-scopes">
            <CardHeader className="pb-2"><CardTitle className="text-base">Where it comes from</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              {scopes.map((s) => (
                <Link key={s.n} href={`${links.walkthrough}?scope=${s.n}`} className="block rounded-lg border p-3 transition-colors hover:bg-muted/50" data-testid={`dashboard-scope-${s.n}`}>
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-medium">Scope {s.n}</span>
                    <span className="text-xs text-muted-foreground">{s.label}</span>
                  </div>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{t(s.value)} <span className="text-sm font-normal text-muted-foreground">t</span></p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className={`h-full ${s.color}`} style={{ width: `${pct(s.value)}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{pct(s.value)}% of total</p>
                </Link>
              ))}
            </CardContent>
          </Card>

          {/* Reduction snapshot + next step */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card data-testid="dashboard-reduction">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2"><Leaf className="h-4 w-4 text-primary" /><CardTitle className="text-base">Cutting it down</CardTitle></div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Planned abatement" value={`${t(plan?.totals.abatementT)} t/yr`} />
                <Row label="Actions in the plan" value={`${plan?.actions.length ?? 0}`} />
                {plan?.gaps?.[0] ? (
                  plan.gaps[0].gapT > 0
                    ? <Row label="Gap to your target" value={`${t(plan.gaps[0].gapT)} t still needed`} />
                    : <Row label="Target" value="On track — plan covers it" />
                ) : (
                  <Row label="Target" value="Set a reduction target" muted />
                )}
                <Link href={links.reductions} className="inline-flex items-center gap-1 pt-1 text-sm font-medium text-primary underline underline-offset-4" data-testid="link-dashboard-reductions">
                  Open the reduction plan <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </CardContent>
            </Card>

            <Card data-testid="dashboard-next">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-primary" /><CardTitle className="text-base">Your next step</CardTitle></div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {locked ? (
                  <p>This inventory is signed off. Export the report or start next year's.</p>
                ) : readiness.ready ? (
                  <p>Everything is in place. Review and sign off, then export your GHG Protocol report.</p>
                ) : (
                  <p>{readiness.openCount} {readiness.openCount === 1 ? "thing is" : "things are"} still open. Keep going in the walkthrough — it takes you Scope 1 → 3.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Link href={links.walkthrough}><Button size="sm" className="gap-1" data-testid="button-dashboard-walkthrough"><Compass className="h-4 w-4" /> {readiness.ready ? "Review" : "Continue"} the walkthrough</Button></Link>
                  <Link href={links.disclosures}><Button size="sm" variant="outline" className="gap-1" data-testid="button-dashboard-report"><FileText className="h-4 w-4" /> Full report</Button></Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function MiniStat({ label, value, sub, testid }: { label: string; value: string; sub: string; testid: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-2xl font-semibold tabular-nums" data-testid={testid}>{value}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={muted ? "text-muted-foreground" : "font-medium tabular-nums"}>{value}</span>
    </div>
  );
}
