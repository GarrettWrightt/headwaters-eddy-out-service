import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface Result { metric: string; value: number; peers: number; percentile: number; median: number; p25: number; p75: number; position: "leader" | "middle" | "laggard"; unit: string }
interface Bench { industry: string; industryLabel: string; results: Result[]; contributing: boolean; reason?: string }

const POS: Record<string, { label: string; className: string; tone: string }> = {
  leader: { label: "Industry leader", className: "bg-primary/15 text-primary border-primary/30", tone: "bg-emerald-600" },
  middle: { label: "Middle of the pack", className: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900", tone: "bg-amber-500" },
  laggard: { label: "Above industry average", className: "bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-300 dark:border-red-900", tone: "bg-red-600" },
};
const n = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: v < 10 ? 2 : 0 });

/** Where this inventory's intensity ranks against the same industry across every Headwaters client. */
export function BenchmarkCard({ projectId }: { projectId: string }) {
  const { data } = useQuery<Bench>({ queryKey: [`/api/projects/${projectId}/benchmark`] });
  if (!data || data.results.length === 0) return null;
  return (
    <Card data-testid="card-benchmark">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><Trophy className="h-4 w-4 text-primary" /> Industry ranking</CardTitle>
        <CardDescription>How this client's carbon intensity compares with {data.industryLabel.toLowerCase()} companies across every Headwaters client, anonymously.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.results.map((r) => {
          const span = Math.max(r.p75, r.value, r.median) || 1;
          const pos = (v: number) => `${Math.min(100, (v / span) * 100)}%`;
          return (
            <div key={r.metric} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{r.metric === "perRevenueM" ? "Per revenue" : "Per employee"}: {n(r.value)} <span className="font-normal text-muted-foreground">{r.unit}</span></span>
                <Badge variant="outline" className={POS[r.position].className}>{POS[r.position].label} · better than {Math.round((1 - r.percentile) * 100)}%</Badge>
              </div>
              <div className="relative h-2.5 rounded-full bg-muted" title={`Median ${n(r.median)}, middle half ${n(r.p25)} to ${n(r.p75)}`}>
                <div className="absolute inset-y-0 rounded-full bg-muted-foreground/20" style={{ left: pos(r.p25), right: `calc(100% - ${pos(r.p75)})` }} />
                <div className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background ${POS[r.position].tone}`} style={{ left: pos(r.value) }} />
              </div>
              <p className="text-xs text-muted-foreground">Industry median {n(r.median)}, middle half {n(r.p25)} to {n(r.p75)}. {r.peers} inventories in the pool.</p>
            </div>
          );
        })}
        {!data.contributing && <p className="text-xs text-muted-foreground">Your organization is not contributing to the benchmark pool. Turn it on in Settings to compare.</p>}
      </CardContent>
    </Card>
  );
}
