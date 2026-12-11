import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { AlertTriangle, ArrowLeft, Fuel, Loader2, Zap } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Project } from "@shared/schema";
import type { Cat3Plan } from "@shared/cat3";

type Preview = Cat3Plan & { existingCount: number; existingKg: number; locked: boolean; country: string | null };
const PART: Record<string, string> = { "3a": "Upstream of fuels", "3b": "Upstream of electricity", "3c": "Grid losses" };
const t = (kg: number) => (kg / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 });

/**
 * Scope 3 Category 3: well-to-tank emissions of the fuels in Scope 1 and
 * transmission and distribution losses of the electricity in Scope 2.
 */
export default function Cat3() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const [rate, setRate] = useState("5");
  const url = `/api/projects/${id}/cat3?lossRatePct=${encodeURIComponent(rate || "5")}`;
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const { data, isLoading } = useQuery<Preview>({ queryKey: [url] });
  const apply = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${id}/cat3`, { lossRatePct: Number(rate) })).json(),
    onSuccess: (r: { created: number; replaced: number; totalKg: number }) => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`/api/projects/${id}`) || (q.queryKey[0] === "/api/projects" && q.queryKey[1] === id) });
      toast({ title: `Added ${r.created} Category 3 entries (${t(r.totalKg)} tCO2e)`, description: r.replaced ? `Replaced ${r.replaced} earlier automatic entries.` : undefined });
    },
    onError: (e: Error) => toast({ title: "Could not add entries", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      {project && <InventoryStepper project={project} />}
      <div>
        <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>
        <h1 className="text-2xl font-semibold flex items-center gap-2 mt-2"><Fuel className="h-6 w-6 text-primary" /> Category 3: fuel and energy upstream</h1>
        <p className="text-muted-foreground mt-1 max-w-3xl">
          The fuel you burn was extracted, refined and transported before it reached you, and some of the electricity you pay for is lost
          on the grid. Headwaters calculates both from your Scope 1 and Scope 2 entries. Re-run it after those change; earlier automatic entries are replaced, never doubled.
        </p>
      </div>

      {isLoading || !data ? <Skeleton className="h-64" /> : (
        <>
          <Card>
            <CardContent className="py-4 flex flex-wrap items-end gap-4">
              <div>
                <p className="text-xs text-muted-foreground">Category 3 total</p>
                <p className="text-3xl font-semibold tabular-nums">{t(data.totalKg)} <span className="text-base font-normal">tCO2e</span></p>
                {data.existingCount > 0 && <p className="text-xs text-muted-foreground">Currently recorded: {t(data.existingKg)} t in {data.existingCount} automatic entries</p>}
              </div>
              {(data.country ?? "").toUpperCase() !== "GB" && (
                <div className="space-y-1">
                  <Label className="text-xs">Grid loss rate (%)</Label>
                  <Input className="h-9 w-24" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} data-testid="input-loss-rate" />
                </div>
              )}
              <div className="ml-auto">
                {canWrite && (
                  <Button onClick={() => apply.mutate()} disabled={apply.isPending || data.locked || data.lines.length === 0} data-testid="button-apply-cat3">
                    {apply.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{data.existingCount ? "Update Category 3 entries" : "Add to inventory"}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
          {data.locked && <p className="text-sm text-amber-700 dark:text-amber-400">This inventory is signed off and locked. Reopen it to change Category 3.</p>}

          <Card>
            <CardHeader><CardTitle className="text-base">Calculated lines</CardTitle><CardDescription>One line per source entry. Factors come from UK DESNZ well-to-tank tables.</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {data.lines.length === 0 && <p className="text-sm text-muted-foreground">No Scope 1 fuel or Scope 2 electricity entries to base Category 3 on yet.</p>}
              {data.lines.map((l, i) => (
                <div key={l.sourceEntryId + l.part + i} className="flex flex-wrap items-start gap-3 rounded-md border p-3 text-sm">
                  {l.part === "3a" ? <Fuel className="h-4 w-4 mt-0.5 text-muted-foreground" /> : <Zap className="h-4 w-4 mt-0.5 text-muted-foreground" />}
                  <div className="flex-1 min-w-[240px]">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{l.sourceDescription}</span><Badge variant="outline">{PART[l.part]}</Badge>{l.estimated && <Badge variant="secondary">Estimate</Badge>}</div>
                    <p className="text-xs text-muted-foreground mt-1">{l.factorLabel}. {l.method}</p>
                  </div>
                  <span className="tabular-nums font-medium">{t(l.kg)} t</span>
                </div>
              ))}
            </CardContent>
          </Card>

          {data.skipped.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-500" /> Not calculated</CardTitle><CardDescription>Fix these entries' fuel description or unit, then refresh.</CardDescription></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.skipped.map((s) => <div key={s.entryId}><span className="font-medium">{s.description}</span>: <span className="text-muted-foreground">{s.reason}</span></div>)}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
