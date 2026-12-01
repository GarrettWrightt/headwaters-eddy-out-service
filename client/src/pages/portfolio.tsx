import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowDown, ArrowUp, BarChart3, Download, Lock, Search, Send } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Benchmark, PortfolioRow } from "@shared/portfolio";

type Row = PortfolioRow & { benchmarks: Benchmark[] };
interface PortfolioData {
  totals: { inventories: number; clients: number; totalMarketT: number; approved: number; awaitingApproval: number; empty: number; qualityScore: number | null };
  rows: Row[];
}
type SortKey = "projectName" | "totalMarketT" | "qualityScore" | "perRevenueM" | "sb253";

const fmtT = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });
const pct = (n: number | undefined) => (n == null ? "-" : `${Math.round(n * 100)}%`);
const FRAMEWORKS: Array<[string, string]> = [["sb253", "SB 253"], ["vsme", "VSME"], ["cdp", "CDP"]];

function qualityTone(score: number | null) {
  if (score == null) return "text-muted-foreground";
  return score <= 2.5 ? "text-emerald-700 dark:text-emerald-400" : score <= 3.5 ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400";
}

/** A strip showing where one inventory's intensity sits between its peers' quartiles. */
function BenchmarkStrip({ b }: { b: Benchmark }) {
  const tone = b.position === "leader" ? "bg-emerald-600" : b.position === "laggard" ? "bg-red-600" : "bg-amber-500";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="w-28 cursor-help" aria-label={`Percentile ${Math.round(b.percentile * 100)} among ${b.peers} peers`}>
          <div className="relative h-2 rounded-full bg-muted">
            <div className="absolute inset-y-0 left-1/4 right-1/4 rounded-full bg-muted-foreground/20" />
            <div className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background ${tone}`} style={{ left: `${b.percentile * 100}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">{b.position === "leader" ? "Lowest quartile" : b.position === "laggard" ? "Highest quartile" : "Middle half"}</p>
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">
        Compared with {b.peers} inventories in {b.peerGroup === "portfolio" ? "your portfolio" : `the ${b.peerGroup} industry in your portfolio`}.
        Median {b.median.toFixed(1)}, middle half {b.p25.toFixed(1)} to {b.p75.toFixed(1)} {b.metric === "perRevenueM" ? "tCO2e per million revenue" : "tCO2e per employee"}.
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Consultant portfolio: every client inventory on one screen, sortable, with
 * data quality, sign-off, disclosure readiness and intensity benchmarks.
 */
export default function Portfolio() {
  const { data, isLoading } = useQuery<PortfolioData>({ queryKey: ["/api/portfolio"] });
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "totalMarketT", desc: true });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.rows ?? []).filter((r) => !q || [r.projectName, r.clientName, r.industry].some((v) => v?.toLowerCase().includes(q)));
    const val = (r: Row): number | string => sort.key === "projectName" ? `${r.clientName ?? ""} ${r.projectName}`.toLowerCase() : sort.key === "sb253" ? r.readiness.sb253 ?? -1 : (r[sort.key] as number | null) ?? -Infinity;
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
      return sort.desc ? -c : c;
    });
  }, [data, search, sort]);

  const header = (key: SortKey, label: string, className = "") => (
    <th className={`px-3 py-2 font-medium ${className}`}>
      <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "projectName" }))}>
        {label}{sort.key === key && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  );

  const exportCsv = () => {
    const cols = ["Client", "Industry", "Inventory", "Period end", "Scope 1 t", "Scope 2 market t", "Scope 3 t", "Total market t", "Data quality", "Sign-off", "SB 253 readiness", "VSME readiness", "tCO2e per million revenue", "tCO2e per employee"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = rows.map((r) => [r.clientName, r.industry, r.projectName, r.periodEnd, r.scope1T, r.scope2MarketT, r.scope3T, r.totalMarketT, r.qualityScore?.toFixed(2), r.signoff, pct(r.readiness.sb253), pct(r.readiness.vsme), r.perRevenueM, r.perEmployee].map(esc).join(","));
    const blob = new Blob([[cols.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "headwaters-portfolio.csv"; a.click();
    URL.revokeObjectURL(a.href);
  };

  const t = data?.totals;
  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><BarChart3 className="h-6 w-6 text-primary" /> Portfolio</h1>
          <p className="text-muted-foreground mt-1 max-w-3xl">Every client inventory in one place. Sort by footprint, data quality or readiness, and see how each client's intensity compares with similar clients you serve.</p>
        </div>
        <Button variant="outline" className="gap-1" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4" /> Export CSV</Button>
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        {isLoading || !t ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />) : (
          <>
            <Stat label="Clients" value={String(t.clients)} sub={`${t.inventories} inventories`} />
            <Stat label="Footprint under management" value={`${fmtT(t.totalMarketT)} t`} sub="tCO2e, market-based" />
            <Stat label="Data quality" value={t.qualityScore != null ? t.qualityScore.toFixed(1) : "-"} sub="1 best, 5 weakest; emissions-weighted" valueClass={qualityTone(t.qualityScore)} />
            <Stat label="Signed off" value={String(t.approved)} sub={`${t.awaitingApproval} awaiting approval`} />
            <Stat label="Not started" value={String(t.empty)} sub="inventories with no entries" />
          </>
        )}
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Inventories</CardTitle>
            <CardDescription>Benchmarks compare inventories inside your organization only, by industry when three or more share one.</CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search client, inventory, industry" className="pl-8" data-testid="input-portfolio-search" />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  {header("projectName", "Client / inventory", "min-w-[220px]")}
                  {header("totalMarketT", "tCO2e", "text-right")}
                  <th className="px-3 py-2 font-medium min-w-[140px]">Scope mix</th>
                  {header("qualityScore", "Quality")}
                  <th className="px-3 py-2 font-medium">Sign-off</th>
                  {header("sb253", "Readiness")}
                  {header("perRevenueM", "Intensity", "min-w-[150px]")}
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={7} className="p-4"><Skeleton className="h-8" /></td></tr>}
                {!isLoading && rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No inventories match.</td></tr>}
                {rows.map((r) => {
                  const total = r.scope1T + r.scope2MarketT + r.scope3T;
                  const rev = r.benchmarks.find((b) => b.metric === "perRevenueM");
                  const emp = r.benchmarks.find((b) => b.metric === "perEmployee");
                  return (
                    <tr key={r.projectId} className="border-b last:border-0 hover:bg-muted/30" data-testid={`row-portfolio-${r.projectId}`}>
                      <td className="px-3 py-3">
                        <Link href={`/projects/${r.projectId}`} className="font-medium hover:underline">{r.clientName ?? "No client"}</Link>
                        <div className="text-xs text-muted-foreground">{r.projectName}{r.industry ? ` · ${r.industry}` : ""} · {r.periodEnd.slice(0, 4)}</div>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-medium">{r.entryCount ? fmtT(r.totalMarketT) : <span className="text-muted-foreground font-normal">No data</span>}</td>
                      <td className="px-3 py-3">
                        {total > 0 ? (
                          <div className="flex h-2 w-32 overflow-hidden rounded-full bg-muted" aria-label={`Scope 1 ${pct(r.scope1T / total)}, Scope 2 ${pct(r.scope2MarketT / total)}, Scope 3 ${pct(r.scope3T / total)}`}>
                            <div className="bg-chart-1" style={{ width: `${(r.scope1T / total) * 100}%` }} />
                            <div className="bg-chart-2" style={{ width: `${(r.scope2MarketT / total) * 100}%` }} />
                            <div className="bg-chart-3" style={{ width: `${(r.scope3T / total) * 100}%` }} />
                          </div>
                        ) : <span className="text-xs text-muted-foreground">-</span>}
                      </td>
                      <td className={`px-3 py-3 tabular-nums ${qualityTone(r.qualityScore)}`}>{r.qualityScore != null ? <>{r.qualityScore.toFixed(1)} <span className="text-xs">{r.qualityGrade}</span></> : "-"}</td>
                      <td className="px-3 py-3">
                        {r.signoff === "approved" ? <Badge variant="outline" className="gap-1"><Lock className="h-3 w-3" /> Locked</Badge>
                          : r.signoff === "submitted" ? <Badge variant="secondary" className="gap-1"><Send className="h-3 w-3" /> Awaiting</Badge>
                          : <span className="text-xs text-muted-foreground">Draft</span>}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex gap-2 text-xs">
                          {FRAMEWORKS.map(([k, label]) => (
                            <Link key={k} href={`/projects/${r.projectId}/disclosures`} className="rounded border px-1.5 py-0.5 hover:bg-muted" title={`${label} readiness`}>
                              <span className="text-muted-foreground">{label}</span> <span className="tabular-nums">{pct(r.readiness[k])}</span>
                            </Link>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {r.perRevenueM != null ? (
                          <div className="space-y-1">
                            <div className="text-xs tabular-nums">{r.perRevenueM.toFixed(1)} t / M {r.revenueCurrency}</div>
                            {rev && <BenchmarkStrip b={rev} />}
                          </div>
                        ) : r.perEmployee != null ? (
                          <div className="space-y-1"><div className="text-xs tabular-nums">{r.perEmployee.toFixed(1)} t / employee</div>{emp && <BenchmarkStrip b={emp} />}</div>
                        ) : (
                          <Link href={`/projects/${r.projectId}/disclosures`} className="text-xs text-muted-foreground underline-offset-2 hover:underline">Add revenue or headcount</Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground flex items-center gap-3">
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-chart-1" /> Scope 1</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-chart-2" /> Scope 2 (market)</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-chart-3" /> Scope 3</span>
      </p>
    </div>
  );
}

function Stat({ label, value, sub, valueClass = "" }: { label: string; value: string; sub: string; valueClass?: string }) {
  return (
    <Card><CardContent className="py-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`text-2xl font-semibold tabular-nums ${valueClass}`}>{value}</p><p className="text-xs text-muted-foreground">{sub}</p></CardContent></Card>
  );
}
