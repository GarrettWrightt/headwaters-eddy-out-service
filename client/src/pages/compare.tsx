import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, GitCompareArrows, Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Project } from "@shared/schema";
import type { YoyComparison, SourceChange } from "@shared/yoy";

interface Option { id: string; name: string; periodStart: string; periodEnd: string }
interface Response { previous: Option | null; options: Option[]; comparison: YoyComparison | null }

const t = (n: number, signed = false) => `${signed && n > 0 ? "+" : ""}${n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0 })}`;
const tone = (n: number) => (n > 0.0005 ? "text-red-700 dark:text-red-400" : n < -0.0005 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground");
const SCOPE = ["", "Scope 1", "Scope 2", "Scope 3"];

/** Waterfall from last period's total to this period's, one bar per effect. */
function Waterfall({ c, prevLabel, curLabel }: { c: YoyComparison; prevLabel: string; curLabel: string }) {
  const steps: Array<{ label: string; value: number; total?: boolean; hint: string }> = [
    { label: prevLabel, value: c.previousTotalT, total: true, hint: "Previous total" },
    { label: "Activity", value: c.effects.activityT, hint: "More or less fuel, electricity, travel or spend, at last period's factors" },
    { label: "Emission factors", value: c.effects.factorT, hint: "Different factors for the same activity, e.g. a cleaner grid or a supplier's own data" },
    { label: "New sources", value: c.effects.newSourcesT, hint: "Sources reported only this period" },
    { label: "Removed sources", value: c.effects.removedSourcesT, hint: "Sources reported only last period" },
    { label: "Unit or method change", value: c.effects.unexplainedT, hint: "Change that cannot be split because units differ or activity is missing" },
    { label: curLabel, value: c.currentTotalT, total: true, hint: "Current total" },
  ].filter((s) => s.total || Math.abs(s.value) >= 0.0005);
  let running = 0;
  const bars = steps.map((s) => {
    const start = s.total ? 0 : running;
    const end = s.total ? s.value : running + s.value;
    running = s.total ? s.value : end;
    return { ...s, lo: Math.min(start, end), hi: Math.max(start, end) };
  });
  // Zoom the axis so small effects stay visible next to large totals; say where it starts.
  const max = Math.max(...bars.map((b) => b.hi), 0.001);
  const floorCandidate = Math.min(...bars.map((b) => (b.total ? b.value : b.lo))) * 0.85;
  const min = floorCandidate > max * 0.25 ? floorCandidate : 0;
  const pos = (v: number) => ((Math.max(v, min) - min) / (max - min)) * 100;
  return (
    <div className="space-y-2" role="img" aria-label={`Waterfall from ${t(c.previousTotalT)} to ${t(c.currentTotalT)} tCO2e`}>
      {bars.map((b) => (
        <div key={b.label} className="grid grid-cols-[minmax(0,9rem)_1fr_5.5rem] items-center gap-3 text-sm" title={b.hint}>
          <span className={`truncate ${b.total ? "font-medium" : "text-muted-foreground"}`}>{b.label}</span>
          <div className="relative h-6 rounded bg-muted/40">
            <div
              className={`absolute inset-y-0 rounded ${b.total ? "bg-primary/80" : b.value > 0 ? "bg-red-500/80" : "bg-emerald-600/80"}`}
              style={{ left: `${pos(b.lo)}%`, width: `max(2px, ${pos(b.hi) - pos(b.lo)}%)` }}
            />
          </div>
          <span className={`text-right tabular-nums ${b.total ? "font-medium" : tone(b.value)}`}>{t(b.value, !b.total)} t</span>
        </div>
      ))}
      {min > 0 && <p className="text-xs text-muted-foreground">Axis starts at {t(min)} t so smaller effects are visible.</p>}
    </div>
  );
}

function driverText(s: SourceChange) {
  if (s.kind === "new") return "New this period";
  if (s.kind === "removed") return "Not reported this period";
  if (s.unexplainedT != null) return "Unit or method changed";
  const parts = [];
  if (s.activityChangePct != null) parts.push(`activity ${s.activityChangePct >= 0 ? "+" : ""}${s.activityChangePct.toFixed(0)}%`);
  if (s.factorChangePct != null) parts.push(`factor ${s.factorChangePct >= 0 ? "+" : ""}${s.factorChangePct.toFixed(0)}%`);
  return parts.join(", ");
}

/**
 * Year-over-year comparison: what changed between two inventories and why,
 * separating real activity changes from emission-factor and boundary changes.
 */
export default function Compare() {
  const { id } = useParams<{ id: string }>();
  const [withId, setWithId] = useState<string | null>(null);
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const url = `/api/projects/${id}/comparison${withId ? `?with=${withId}` : ""}`;
  const { data, isLoading } = useQuery<Response>({ queryKey: [url] });
  const c = data?.comparison;
  const yr = (o?: { periodEnd: string } | null) => (o ? String(o.periodEnd).slice(0, 4) : "");

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      {project && <InventoryStepper project={project} />}
      <div>
        <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>
        <div className="flex flex-wrap items-end justify-between gap-3 mt-2">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2"><GitCompareArrows className="h-6 w-6 text-primary" /> Year-over-year</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl">See what changed and why: real changes in activity, different emission factors, or sources that came and went.</p>
          </div>
          {data && data.options.length > 0 && (
            <div className="w-full sm:w-72">
              <p className="text-xs text-muted-foreground mb-1">Compare with</p>
              <Select value={data.previous?.id ?? ""} onValueChange={setWithId}>
                <SelectTrigger data-testid="select-compare-with"><SelectValue placeholder="Choose an inventory" /></SelectTrigger>
                <SelectContent>{data.options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name} ({String(o.periodStart).slice(0, 4)})</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>

      {isLoading && <Skeleton className="h-64" />}
      {data && !c && (
        <Card><CardContent className="py-10 text-center text-muted-foreground space-y-2">
          <p>There is no other inventory for this client to compare with yet.</p>
          <p className="text-sm">Create next year's project for the same client, and this page will compare the two.</p>
        </CardContent></Card>
      )}

      {c && data?.previous && project && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Tile label={`${yr(data.previous)} · ${data.previous.name}`} value={`${t(c.previousTotalT)} t`} />
            <Tile label={`${String(project.reportingPeriodEnd).slice(0, 4)} · ${project.name}`} value={`${t(c.currentTotalT)} t`} />
            <Tile label="Change" value={`${t(c.deltaT, true)} t`} valueClass={tone(c.deltaT)} sub={c.deltaPct != null ? `${c.deltaPct >= 0 ? "+" : ""}${c.deltaPct.toFixed(1)}%` : undefined} />
            <Tile label="By scope" value="" sub={c.byScope.map((s) => `S${s.scope} ${t(s.deltaT, true)}`).join(" · ")} />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader><CardTitle className="text-base">Where the change came from</CardTitle><CardDescription>tCO2e. Hover a row for what it covers.</CardDescription></CardHeader>
              <CardContent><Waterfall c={c} prevLabel={yr(data.previous) || "Previous"} curLabel={String(project.reportingPeriodEnd).slice(0, 4) || "Current"} /></CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle className="text-base">What to tell the client</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm" data-testid="list-yoy-highlights">
                  {c.highlights.map((h) => <li key={h} className="flex gap-2"><Info className="h-4 w-4 mt-0.5 shrink-0 text-primary" />{h}</li>)}
                </ul>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">By source</CardTitle><CardDescription>Entries are matched across years by scope, category and description; month and year labels are ignored.</CardDescription></CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium min-w-[200px]">Source</th>
                      <th className="px-3 py-2 font-medium text-right">{yr(data.previous)}</th>
                      <th className="px-3 py-2 font-medium text-right">{String(project.reportingPeriodEnd).slice(0, 4)}</th>
                      <th className="px-3 py-2 font-medium text-right">Change</th>
                      <th className="px-3 py-2 font-medium text-right">Activity effect</th>
                      <th className="px-3 py-2 font-medium text-right">Factor effect</th>
                      <th className="px-3 py-2 font-medium">Driver</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.sources.map((s) => (
                      <tr key={s.key + s.kind} className="border-b last:border-0">
                        <td className="px-3 py-2"><div>{s.label}</div><div className="text-xs text-muted-foreground">{SCOPE[s.scope]}{s.unit ? ` · ${s.unit}` : ""}</div></td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.kind === "new" ? "-" : t(s.previousT)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.kind === "removed" ? "-" : t(s.currentT)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums font-medium ${tone(s.deltaT)}`}>{t(s.deltaT, true)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums ${s.activityEffectT != null ? tone(s.activityEffectT) : "text-muted-foreground"}`}>{s.activityEffectT != null ? t(s.activityEffectT, true) : "-"}</td>
                        <td className={`px-3 py-2 text-right tabular-nums ${s.factorEffectT != null ? tone(s.factorEffectT) : "text-muted-foreground"}`}>{s.factorEffectT != null ? t(s.factorEffectT, true) : "-"}</td>
                        <td className="px-3 py-2 text-xs">{s.kind !== "both" ? <Badge variant="outline">{driverText(s)}</Badge> : driverText(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub, valueClass = "" }: { label: string; value: string; sub?: string; valueClass?: string }) {
  return (
    <Card><CardContent className="py-4"><p className="text-xs text-muted-foreground truncate">{label}</p>{value && <p className={`text-2xl font-semibold tabular-nums ${valueClass}`}>{value}</p>}{sub && <p className={`text-xs ${value ? "text-muted-foreground" : "mt-2 text-sm"}`}>{sub}</p>}</CardContent></Card>
  );
}
