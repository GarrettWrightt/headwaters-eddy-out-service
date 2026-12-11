import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Lightbulb, Loader2, Plus, Target, Trash2, TrendingDown } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project, ReductionAction } from "@shared/schema";
import { actionCategories, type MaccBar, type Suggestion, type TargetGap } from "@shared/macc";

type Action = ReductionAction & { costPerTonne: number | null };
interface Plan {
  discountRatePct: number;
  currentT: number;
  actions: Action[];
  macc: MaccBar[];
  uncostedIds: string[];
  totals: { abatementT: number; annualNetCost: number; capex: number };
  gaps: Array<TargetGap & { targetId: string; scope: number | null; notes: string | null }>;
  suggestions: Suggestion[];
}

const n = (v: number, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d });
const money = (v: number) => v.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const STATUS: Record<string, string> = { idea: "Idea", planned: "Planned", in_progress: "In progress", done: "Done" };
const CAT_COLOR: Record<string, string> = {
  efficiency: "bg-chart-1", renewable_electricity: "bg-chart-2", electrification: "bg-chart-3", fuel_switch: "bg-chart-4",
  refrigerants: "bg-chart-5", travel: "bg-chart-1/60", supply_chain: "bg-chart-2/60", waste: "bg-chart-3/60", other: "bg-muted-foreground/50",
};

/** Marginal abatement cost curve: width = tonnes abated, height = cost per tonne. */
function MaccChart({ bars }: { bars: MaccBar[] }) {
  if (!bars.length) return <p className="text-sm text-muted-foreground">Add capex, savings and lifetime to actions to place them on the curve.</p>;
  const totalT = bars.reduce((s, b) => s + b.abatementT, 0);
  // One very expensive action would flatten every other bar; clip it and label its real value.
  const mags = bars.map((b) => Math.abs(b.costPerTonne)).sort((a, b) => b - a);
  const cap = mags.length > 1 && mags[0] > 3 * mags[1] && mags[1] > 0 ? mags[1] * 1.3 : Infinity;
  const clip = (v: number) => Math.max(-cap, Math.min(cap, v));
  const maxPos = Math.max(0, ...bars.map((b) => clip(b.costPerTonne)));
  const maxNeg = Math.max(0, ...bars.map((b) => -clip(b.costPerTonne)));
  const span = maxPos + maxNeg || 1;
  const zero = (maxPos / span) * 100; // % from top where cost = 0
  const categories = [...new Set(bars.map((b) => b.category))];
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative w-14 shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {maxPos > 0 && <span className="absolute right-0 top-0">{money(maxPos)}/t</span>}
          <span className="absolute right-0 -translate-y-1/2" style={{ top: `${zero}%` }}>$0/t</span>
          {maxNeg > 0 && <span className="absolute right-0 bottom-0">{money(-maxNeg)}/t</span>}
        </div>
        <div className="relative h-64 flex-1 rounded-md border bg-muted/20" role="img" aria-label="Marginal abatement cost curve">
          <div className="absolute inset-x-0 border-t border-foreground/40" style={{ top: `${zero}%` }} />
          {bars.map((b) => {
            const v = clip(b.costPerTonne);
            const h = (Math.abs(v) / span) * 100;
            const clipped = v !== b.costPerTonne;
            return (
              <Tooltip key={b.id}>
                <TooltipTrigger asChild>
                  <div
                    className={`absolute border-r border-background ${CAT_COLOR[b.category] ?? CAT_COLOR.other} ${b.status === "done" ? "opacity-50" : ""} hover:brightness-110 cursor-help`}
                    style={{ left: `${(b.startT / totalT) * 100}%`, width: `${(b.abatementT / totalT) * 100}%`, top: v >= 0 ? `${zero - h}%` : `${zero}%`, height: `max(2px, ${h}%)` }}
                  >
                    {clipped && <span className="absolute -top-0 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-background/90 px-1 text-[10px] font-medium">↑ {money(b.costPerTonne)}/t</span>}
                  </div>
                </TooltipTrigger>
                <TooltipContent className="text-xs max-w-xs">
                  <p className="font-medium">{b.name}</p>
                  <p>{n(b.abatementT, 1)} tCO2e/yr at {money(b.costPerTonne)}/t ({b.costPerTonne < 0 ? "saves" : "costs"} {money(Math.abs(b.annualCost))}/yr)</p>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </div>
      <div className="ml-16 flex justify-between text-xs text-muted-foreground"><span>0 t</span><span>Cumulative abatement: {n(totalT, 0)} tCO2e/yr</span></div>
      <div className="ml-16 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {categories.map((c) => <span key={c} className="inline-flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-sm ${CAT_COLOR[c] ?? CAT_COLOR.other}`} />{actionCategories[c as keyof typeof actionCategories] ?? c}</span>)}
      </div>
      <p className="ml-16 text-xs text-muted-foreground">Bars below the line pay for themselves. Width is annual abatement; faded bars are done. Hover a bar for details.</p>
    </div>
  );
}

function NumberCell({ value, onSave, disabled, prefix }: { value: number | null; onSave: (v: string) => void; disabled: boolean; prefix?: string }) {
  const [v, setV] = useState(value == null ? "" : String(value));
  useEffect(() => setV(value == null ? "" : String(value)), [value]);
  return (
    <div className="relative">
      {prefix && <span className="absolute left-2 top-1.5 text-xs text-muted-foreground">{prefix}</span>}
      <Input className={`h-8 w-24 text-right text-xs ${prefix ? "pl-5" : ""}`} inputMode="decimal" value={v} disabled={disabled}
        onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== (value == null ? "" : String(value))) onSave(v); }} />
    </div>
  );
}

/**
 * Reduction plan: actions with abatement and cost, a MAC curve, sized
 * suggestions from the inventory, and progress against each target.
 */
export default function ReductionPlan() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = [`/api/projects/${id}/reduction-plan`];
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const { data: plan, isLoading } = useQuery<Plan>({ queryKey: key });
  const [adding, setAdding] = useState(false);
  const [rate, setRate] = useState("");
  useEffect(() => { if (plan) setRate(String(plan.discountRatePct)); }, [plan?.discountRatePct]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const onError = (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" });
  const create = useMutation({ mutationFn: async (body: Record<string, unknown>) => (await apiRequest("POST", `/api/projects/${id}/reduction-actions`, body)).json(), onSuccess: refresh, onError });
  const patch = useMutation({ mutationFn: async ({ actionId, body }: { actionId: string; body: Record<string, unknown> }) => (await apiRequest("PATCH", `/api/projects/${id}/reduction-actions/${actionId}`, body)).json(), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: async (actionId: string) => apiRequest("DELETE", `/api/projects/${id}/reduction-actions/${actionId}`), onSuccess: refresh, onError });
  const saveRate = useMutation({
    mutationFn: async () => (await apiRequest("PATCH", `/api/projects/${id}`, { planDiscountRatePct: Number(rate) })).json(),
    onSuccess: () => { refresh(); queryClient.invalidateQueries({ queryKey: ["/api/projects", id] }); },
    onError,
  });

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      {project && <InventoryStepper project={project} />}
      <div>
        <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>
        <div className="flex flex-wrap items-end justify-between gap-3 mt-2">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2"><TrendingDown className="h-6 w-6 text-primary" /> Reduction plan</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl">Turn targets into a costed plan. Rank actions by cost per tonne, see what pays for itself, and check whether the plan closes the gap.</p>
          </div>
          {canWrite && <Button className="gap-1" onClick={() => setAdding(true)} data-testid="button-add-action"><Plus className="h-4 w-4" /> Add action</Button>}
        </div>
      </div>

      {isLoading || !plan ? <Skeleton className="h-72" /> : (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Tile label="Current emissions" value={`${n(plan.currentT)} t`} sub="tCO2e, market-based" />
            <Tile label="Planned abatement" value={`${n(plan.totals.abatementT)} t/yr`} sub={`${plan.actions.length} actions`} />
            <Tile label="Upfront cost" value={money(plan.totals.capex)} sub="Total capex" />
            <Tile label="Net annual cost" value={money(plan.totals.annualNetCost)} sub={plan.totals.annualNetCost < 0 ? "The costed plan saves money" : `Costed actions, ${plan.discountRatePct}% discount rate`} />
          </div>

          {plan.gaps.length === 0 ? (
            <Card><CardContent className="py-5 text-sm text-muted-foreground flex items-center gap-2"><Target className="h-4 w-4" />No reduction target yet. <Link href="/reduction-targets" className="underline">Set one</Link> to see whether the plan closes the gap.</CardContent></Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {plan.gaps.map((g) => {
                const pct = (v: number) => (g.requiredT > 0 ? Math.min(100, (v / g.requiredT) * 100) : 100);
                return (
                  <Card key={g.targetId} data-testid={`card-gap-${g.targetId}`}>
                    <CardContent className="py-4 space-y-2">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="font-medium">{g.scope ? `Scope ${g.scope}` : "All scopes"} target, {g.targetYear}</span>
                        <span className="text-muted-foreground">{n(g.targetT)} t goal</span>
                      </div>
                      <div className="h-3 rounded-full bg-muted overflow-hidden flex">
                        <div className="h-3 bg-primary" style={{ width: `${pct(g.doneT)}%` }} />
                        <div className="h-3 bg-primary/35" style={{ width: `${Math.max(0, pct(g.doneT + g.plannedT) - pct(g.doneT))}%` }} />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {g.requiredT <= 0 ? "Current emissions are already at or below the target."
                          : g.gapT <= 0 ? `The plan covers the ${n(g.requiredT)} t still needed, with ${n(-g.gapT)} t to spare.`
                          : `Needs ${n(g.requiredT)} t more; the plan covers ${n(g.plannedT)} t, leaving a ${n(g.gapT)} t gap.`}
                        {g.doneT > 0 && ` ${n(g.doneT)} t from completed actions is already reflected in later inventories.`}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-base">Marginal abatement cost curve</CardTitle>
                <CardDescription>Capex is annualized over each action's lifetime at the discount rate.</CardDescription>
              </div>
              <div className="flex items-end gap-2">
                <div className="space-y-1"><Label className="text-xs">Discount rate (%)</Label><Input className="h-8 w-20" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} disabled={!canWrite} /></div>
                {canWrite && Number(rate) !== plan.discountRatePct && <Button size="sm" variant="outline" className="h-8" onClick={() => saveRate.mutate()}>Apply</Button>}
              </div>
            </CardHeader>
            <CardContent><MaccChart bars={plan.macc} /></CardContent>
          </Card>

          {plan.suggestions.length > 0 && canWrite && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><Lightbulb className="h-4 w-4 text-amber-500" /> Suggested from this inventory</CardTitle>
                <CardDescription>Sized from your largest sources with conservative rules of thumb. Add one, then fill in its costs.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {plan.suggestions.map((s) => (
                  <div key={s.name} className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
                    <div className="flex-1 min-w-[220px]">
                      <div className="font-medium">{s.name}</div>
                      <div className="text-xs text-muted-foreground">{s.assumption}</div>
                    </div>
                    <span className="tabular-nums text-muted-foreground">≈ {n(s.abatementT, 1)} t/yr</span>
                    <Button size="sm" variant="outline" className="gap-1" disabled={create.isPending}
                      onClick={() => create.mutate({ name: s.name, category: s.category, scope: s.scope, abatementT: s.abatementT, lifetimeYears: s.lifetimeYears, status: "idea", notes: s.assumption })}>
                      <Plus className="h-3 w-3" /> Add
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle className="text-base">Actions</CardTitle><CardDescription>Cheapest per tonne first. Edits save when you leave a field.</CardDescription></CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium min-w-[220px]">Action</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium text-right">t/yr</th>
                      <th className="px-3 py-2 font-medium text-right">Capex</th>
                      <th className="px-3 py-2 font-medium text-right">Savings/yr</th>
                      <th className="px-3 py-2 font-medium text-right">Life (yrs)</th>
                      <th className="px-3 py-2 font-medium text-right">$/tCO2e</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {plan.actions.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">No actions yet. Add a suggestion above or your own.</td></tr>}
                    {plan.actions.map((a) => {
                      const save = (field: string) => (v: string) => patch.mutate({ actionId: a.id, body: { [field]: v.trim() === "" ? null : Number(v.replace(/[,$]/g, "")) } });
                      return (
                        <tr key={a.id} className="border-b last:border-0 align-top" data-testid={`row-action-${a.id}`}>
                          <td className="px-3 py-2">
                            <div className="font-medium">{a.name}</div>
                            <div className="text-xs text-muted-foreground">{actionCategories[a.category as keyof typeof actionCategories] ?? a.category} · Scope {a.scope}</div>
                          </td>
                          <td className="px-3 py-2">
                            <Select value={a.status} onValueChange={(v) => patch.mutate({ actionId: a.id, body: { status: v } })} disabled={!canWrite}>
                              <SelectTrigger className="h-8 w-[120px] text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>{Object.entries(STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                            </Select>
                          </td>
                          <td className="px-3 py-2"><div className="flex justify-end"><NumberCell value={a.abatementT} onSave={save("abatementT")} disabled={!canWrite} /></div></td>
                          <td className="px-3 py-2"><div className="flex justify-end"><NumberCell value={a.capex} onSave={save("capex")} disabled={!canWrite} prefix="$" /></div></td>
                          <td className="px-3 py-2"><div className="flex justify-end"><NumberCell value={a.annualSavings} onSave={save("annualSavings")} disabled={!canWrite} prefix="$" /></div></td>
                          <td className="px-3 py-2"><div className="flex justify-end"><NumberCell value={a.lifetimeYears} onSave={save("lifetimeYears")} disabled={!canWrite} /></div></td>
                          <td className={`px-3 py-2 text-right tabular-nums font-medium ${a.costPerTonne == null ? "text-muted-foreground font-normal" : a.costPerTonne < 0 ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
                            {a.costPerTonne == null ? <Badge variant="outline" className="font-normal">Add costs</Badge> : money(a.costPerTonne)}
                          </td>
                          <td className="px-3 py-2">{canWrite && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove.mutate(a.id)} aria-label={`Remove ${a.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <AddActionDialog open={adding} onOpenChange={setAdding} onCreate={(body) => create.mutateAsync(body).then(() => setAdding(false))} pending={create.isPending} />
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <Card><CardContent className="py-4"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{sub}</p></CardContent></Card>;
}

function AddActionDialog({ open, onOpenChange, onCreate, pending }: { open: boolean; onOpenChange: (o: boolean) => void; onCreate: (b: Record<string, unknown>) => Promise<unknown>; pending: boolean }) {
  const blank = { name: "", category: "efficiency", scope: "2", abatementT: "", capex: "", annualSavings: "", lifetimeYears: "10", status: "planned" };
  const [f, setF] = useState(blank);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Add reduction action</DialogTitle><DialogDescription>Leave costs blank if you do not know them yet; the action still counts toward the target.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>Action *</Label><Input value={f.name} onChange={set("name")} placeholder="e.g. Rooftop solar on the main plant" data-testid="input-action-name" /></div>
          <div className="space-y-1">
            <Label>Category</Label>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(actionCategories).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Scope</Label>
            <Select value={f.scope} onValueChange={(v) => setF({ ...f, scope: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["1", "2", "3"].map((s) => <SelectItem key={s} value={s}>Scope {s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>Abatement (tCO2e/yr) *</Label><Input inputMode="decimal" value={f.abatementT} onChange={set("abatementT")} data-testid="input-action-abatement" /></div>
          <div className="space-y-1"><Label>Lifetime (years)</Label><Input inputMode="numeric" value={f.lifetimeYears} onChange={set("lifetimeYears")} /></div>
          <div className="space-y-1"><Label>Capex ($)</Label><Input inputMode="decimal" value={f.capex} onChange={set("capex")} /></div>
          <div className="space-y-1"><Label>Annual savings ($)</Label><Input inputMode="decimal" value={f.annualSavings} onChange={set("annualSavings")} placeholder="Negative if it costs more to run" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!f.name.trim() || f.abatementT === "" || pending} onClick={() => onCreate({ ...f, scope: Number(f.scope) }).then(() => setF(blank))} data-testid="button-save-action">
            {pending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Add action
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
