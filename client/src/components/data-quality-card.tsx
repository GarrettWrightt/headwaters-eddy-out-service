import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Gauge, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { InventoryQuality } from "@shared/data-quality";
import type { InventoryUncertainty } from "@shared/uncertainty";

const SCORE_LABEL: Record<number, string> = {
  1: "Measured, local factor",
  2: "Good",
  3: "Fair",
  4: "Spend-based or proxy",
  5: "Estimate, weak factor",
};
const BAR_CLASS: Record<number, string> = {
  1: "bg-primary", 2: "bg-primary/70", 3: "bg-amber-400", 4: "bg-orange-400", 5: "bg-red-400",
};

const fmtT = (t: number) => t >= 100 ? Math.round(t).toLocaleString() : t.toFixed(t >= 1 ? 1 : 2);

/**
 * Inventory data quality: emissions-weighted 1-5 score, how emissions split
 * across scores, and the entries where better data would change the total most.
 */
export function DataQualityCard({ projectId }: { projectId: string }) {
  const { data, isLoading, isError } = useQuery<InventoryQuality & { uncertainty?: InventoryUncertainty }>({ queryKey: ["/api/projects", projectId, "data-quality"] });
  if (isLoading || isError || !data) return null;
  if (data.score == null) return null;

  const total = data.totalTco2e || 1;
  return (
    <Card data-testid="card-data-quality">
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Gauge className="h-4 w-4 text-primary" /> Data quality
          <Badge variant="secondary" data-testid="badge-quality-score">{data.score.toFixed(1)} / 5 · {data.grade}</Badge>
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          1 is strongest (measured quantities with a factor for this location), 5 weakest. The score rates how each
          number was produced, weighted by its emissions; it does not prove a number is correct.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" aria-label="Emissions by data quality score">
            {([1, 2, 3, 4, 5] as const).map((s) => data.distribution[s].tco2e > 0 && (
              <div key={s} className={BAR_CLASS[s]} style={{ width: `${(data.distribution[s].tco2e / total) * 100}%` }}
                title={`Score ${s}: ${fmtT(data.distribution[s].tco2e)} tCO2e`} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {([1, 2, 3, 4, 5] as const).filter((s) => data.distribution[s].entries > 0).map((s) => (
              <span key={s} className="flex items-center gap-1">
                <span className={`inline-block h-2 w-2 rounded-full ${BAR_CLASS[s]}`} />
                {s}: {SCORE_LABEL[s]} · {Math.round((data.distribution[s].tco2e / total) * 100)}%
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            By scope: {([1, 2, 3] as const).map((sc) => `Scope ${sc} ${data.byScope[sc]?.toFixed(1) ?? "n/a"}`).join(" · ")}
          </p>
        </div>

        {data.uncertainty?.pct != null && (
          <div className="rounded-md bg-muted/40 p-3 text-sm" data-testid="panel-uncertainty">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">Uncertainty ±{data.uncertainty.pct.toFixed(1)}%</span>
              <Badge variant="outline">{data.uncertainty.rating}</Badge>
              <span className="text-xs text-muted-foreground">95% confidence: {fmtT(data.uncertainty.lowT)} to {fmtT(data.uncertainty.highT)} tCO2e (location-based)</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Combined from each entry's uncertainty (its recorded ± value, or a default from its score: 1 = ±5%, 3 = ±20%, 5 = ±50%).
              {data.uncertainty.drivers[0] && data.uncertainty.drivers[0].varianceShare > 0.3 &&
                ` "${data.uncertainty.drivers[0].description ?? "One entry"}" accounts for ${Math.round(data.uncertainty.drivers[0].varianceShare * 100)}% of it; better data there narrows the range most.`}
            </p>
          </div>
        )}

        {data.priorities.length > 0 && (
          <div className="space-y-2" data-testid="list-quality-priorities">
            <p className="text-sm font-medium">Improve these first</p>
            <p className="text-xs text-muted-foreground">Ranked by the emissions resting on a weak basis, so better data here moves the total most.</p>
            {data.priorities.map((p) => (
              <div key={p.entryId} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{p.description}</span>
                  <span className="text-xs text-muted-foreground">Score {p.score} · {fmtT(p.tco2e)} tCO2e · {Math.round(p.shareOfTotal * 100)}% of total</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{p.improvement}</p>
                <Link href={`?entry=${p.entryId}`} className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline">
                  Open entry <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
