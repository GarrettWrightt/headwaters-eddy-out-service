import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, Loader2, Lock, MapPin, Printer, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export interface SharedView {
  inventory: { name: string; client: string | null; periodStart: string; periodEnd: string; baseYear: string | null; location: string | null; consolidationApproach: string | null; signedOff: boolean; signedOffAt: string | null };
  totals: { scope1T: number; scope2LocationT: number; scope2MarketT: number; scope3T: number; totalLocationT: number; totalMarketT: number };
  scope3ByCategory: Array<{ number: number; label: string; tco2e: number }>;
  topSources: Array<{ description: string; scope: number; tco2e: number }>;
  intensity: { perRevenue: { market: number; unit: string } | null; perEmployee: { market: number } | null };
  quality: { score: number; grade: string } | null;
  verifiedShare: number;
  uncertainty: { pct: number; rating: string; lowT: number; highT: number } | null;
  readiness: Array<{ key: string; name: string; readiness: number }>;
  yoy: { previousYear: string; deltaT: number; deltaPct: number | null } | null;
  brand: { name: string; color: string | null; whiteLabel: boolean; hasLogo: boolean };
  generatedAt: string;
}

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });
const APPROACH: Record<string, string> = { operational_control: "Operational control", financial_control: "Financial control", equity_share: "Equity share" };

async function getJson(url: string) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "This link is not valid.");
  return data;
}

/** Public, read-only inventory summary a consultant shares with a client. */
export default function SharedInventory() {
  const { token } = useParams<{ token: string }>();
  const url = `/api/public/shares/${token}`;
  const { data, error, isLoading } = useQuery<SharedView>({ queryKey: [url], queryFn: () => getJson(url), retry: false });
  const [logoFailed, setLogoFailed] = useState(false);

  if (isLoading) return <div className="min-h-screen grid place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (error || !data) {
    return <div className="min-h-screen grid place-items-center bg-background p-6"><Card className="max-w-md"><CardContent className="py-10 text-center space-y-2"><Lock className="h-8 w-8 mx-auto text-muted-foreground" /><p>{(error as Error)?.message}</p></CardContent></Card></div>;
  }

  const accent = data.brand.color || "hsl(var(--primary))";

  return (
    <div className="min-h-screen bg-background print:bg-white">
      <header className="border-b" style={{ borderTopWidth: 4, borderTopColor: accent }}>
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {data.brand.hasLogo && !logoFailed && <img src={`${url}/logo`} alt="" className="h-9 max-w-[140px] object-contain" onError={() => setLogoFailed(true)} />}
            <span className="font-medium truncate">{data.brand.name}</span>
          </div>
          <Button variant="outline" size="sm" className="gap-1 print:hidden" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print or save PDF</Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        <InventoryReportBody data={data} />
      </main>
    </div>
  );
}

/** The inventory summary itself, shared by client links and the client portal. */
export function InventoryReportBody({ data }: { data: SharedView }) {
  const accent = data.brand.color || "hsl(var(--primary))";
  const { totals: t, inventory: inv } = data;
  const scopes = [
    { label: "Scope 1", sub: "Direct: fuel and refrigerants", value: t.scope1T },
    { label: "Scope 2", sub: "Purchased energy (market-based)", value: t.scope2MarketT },
    { label: "Scope 3", sub: "Value chain", value: t.scope3T },
  ];
  const max3 = Math.max(...data.scope3ByCategory.map((c) => c.tco2e), 0.001);

  return (
    <>
        <div>
          <p className="text-sm text-muted-foreground">{inv.client ?? "Greenhouse gas inventory"}</p>
          <h1 className="text-2xl md:text-3xl font-semibold mt-1">{inv.name}</h1>
          <p className="text-sm text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <span>{inv.periodStart} to {inv.periodEnd}</span>
            {inv.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{inv.location}</span>}
            {inv.consolidationApproach && <span>{APPROACH[inv.consolidationApproach] ?? inv.consolidationApproach}</span>}
            {inv.baseYear && <span>Base year {inv.baseYear}</span>}
            {inv.signedOff && <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" style={{ color: accent }} />Signed off {inv.signedOffAt ? new Date(inv.signedOffAt).toLocaleDateString() : ""}</span>}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="sm:col-span-1" style={{ borderColor: accent }}>
            <CardContent className="py-5">
              <p className="text-xs text-muted-foreground">Total emissions</p>
              <p className="text-3xl font-semibold tabular-nums">{fmt(t.totalMarketT)} <span className="text-base font-normal">tCO2e</span></p>
              <p className="text-xs text-muted-foreground">Market-based. Location-based: {fmt(t.totalLocationT)} t</p>
              {data.uncertainty && <p className="text-xs text-muted-foreground">Uncertainty ±{data.uncertainty.pct.toFixed(1)}% ({data.uncertainty.rating.toLowerCase()})</p>}
              {data.yoy && data.yoy.deltaPct != null && (
                <p className={`mt-2 text-sm inline-flex items-center gap-1 ${data.yoy.deltaT <= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
                  {data.yoy.deltaT <= 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                  {data.yoy.deltaPct >= 0 ? "+" : ""}{data.yoy.deltaPct.toFixed(1)}% vs {data.yoy.previousYear}
                </p>
              )}
            </CardContent>
          </Card>
          <Card><CardContent className="py-5">
            <p className="text-xs text-muted-foreground">Intensity</p>
            {data.intensity.perRevenue ? <p className="text-xl font-semibold tabular-nums">{fmt(data.intensity.perRevenue.market)} <span className="text-sm font-normal">{data.intensity.perRevenue.unit.replace("tCO2e ", "t ")}</span></p> : <p className="text-sm text-muted-foreground mt-1">Not calculated</p>}
            {data.intensity.perEmployee && <p className="text-xs text-muted-foreground">{fmt(data.intensity.perEmployee.market)} t per employee</p>}
          </CardContent></Card>
          <Card><CardContent className="py-5">
            <p className="text-xs text-muted-foreground">Data quality</p>
            {data.quality ? <p className="text-xl font-semibold">{data.quality.grade} <span className="text-sm font-normal text-muted-foreground">({data.quality.score.toFixed(1)} of 5, lower is better)</span></p> : <p className="text-sm text-muted-foreground mt-1">No data yet</p>}
            <p className="text-xs text-muted-foreground">{Math.round(data.verifiedShare * 100)}% of emissions verified</p>
          </CardContent></Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">By scope</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {scopes.map((s) => (
              <div key={s.label} className="grid grid-cols-[8rem_1fr_6rem] items-center gap-3 text-sm">
                <div><div className="font-medium">{s.label}</div><div className="text-xs text-muted-foreground">{s.sub}</div></div>
                <div className="h-3 rounded-full bg-muted"><div className="h-3 rounded-full" style={{ width: `${t.totalMarketT ? (s.value / t.totalMarketT) * 100 : 0}%`, background: accent }} /></div>
                <div className="text-right tabular-nums">{fmt(s.value)} t</div>
              </div>
            ))}
          </CardContent>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Largest sources</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {data.topSources.map((s) => (
                <div key={s.description + s.tco2e} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0"><span className="text-xs text-muted-foreground mr-2">S{s.scope}</span>{s.description}</span>
                  <span className="tabular-nums shrink-0">{fmt(s.tco2e)} t</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Scope 3 by category</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {data.scope3ByCategory.length === 0 && <p className="text-sm text-muted-foreground">No Scope 3 emissions recorded.</p>}
              {data.scope3ByCategory.map((c) => (
                <div key={c.number} className="text-sm">
                  <div className="flex justify-between gap-3"><span>{c.label}</span><span className="tabular-nums">{fmt(c.tco2e)} t</span></div>
                  <div className="h-1.5 rounded-full bg-muted mt-1"><div className="h-1.5 rounded-full" style={{ width: `${(c.tco2e / max3) * 100}%`, background: accent, opacity: 0.7 }} /></div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">Disclosure readiness</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {data.readiness.map((r) => (
              <div key={r.key} className="text-sm">
                <div className="flex justify-between"><span>{r.name}</span><span className="tabular-nums">{Math.round(r.readiness * 100)}%</span></div>
                <div className="h-1.5 rounded-full bg-muted mt-1"><div className="h-1.5 rounded-full" style={{ width: `${r.readiness * 100}%`, background: accent }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground">
          Prepared by {data.brand.name} under the GHG Protocol Corporate Standard. Figures as of {new Date(data.generatedAt).toLocaleString()}.
          {!data.brand.whiteLabel && " Powered by Headwaters."}
        </p>
    </>
  );
}
