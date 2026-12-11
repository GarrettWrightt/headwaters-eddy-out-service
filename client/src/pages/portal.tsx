import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ClipboardList, Download, FileText, Loader2, LogOut, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { downloadFile } from "@/lib/download";
import { InventoryReportBody, type SharedView } from "@/pages/shared-inventory";

interface PortalHome {
  client: { name: string };
  brand: { name: string; color: string | null; whiteLabel: boolean; hasLogo: boolean };
  inventories: Array<{ id: string; name: string; periodStart: string; periodEnd: string; signedOff: boolean; totalMarketT: number; scope1T: number; scope2MarketT: number; scope3T: number; entryCount: number }>;
  tasks: Array<{ id: string; title: string; details: string | null; dueDate: string | null; projectName: string; link: string }>;
}
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });
const FRAMEWORKS: Array<[string, string]> = [["", "All frameworks"], ["sb253", "California SB 253"], ["vsme", "EU VSME"], ["cdp", "CDP"]];

/** Client portal: one client's inventories by year, their reports, and what their consultant needs from them. */
export default function Portal() {
  const { logout } = useAuth() as any;
  const { toast } = useToast();
  const { data, isLoading, error } = useQuery<PortalHome>({ queryKey: ["/api/portal"] });
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const grabReport = async (key: string, label: string) => {
    if (!openId) return;
    setBusyKey(key || "all");
    try {
      await downloadFile(`/api/portal/projects/${openId}/disclosures.pdf${key ? `?framework=${key}` : ""}`, `${label.replace(/[^a-z0-9]+/gi, "-")}-disclosure.pdf`);
    } catch (e) {
      toast({ title: "Couldn't download the report", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setBusyKey(null);
    }
  };
  const { data: view, isLoading: viewLoading } = useQuery<SharedView>({ queryKey: [`/api/portal/projects/${openId}`], enabled: !!openId });
  const [logoFailed, setLogoFailed] = useState(false);
  const accent = data?.brand.color || "hsl(var(--primary))";

  const doLogout = async () => {
    try { if (typeof logout === "function") await logout(); else await fetch("/api/auth/logout", { method: "POST" }); } finally { window.location.href = "/login"; }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b" style={{ borderTopWidth: 4, borderTopColor: accent }}>
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {data?.brand.hasLogo && !logoFailed && <img src="/api/portal/logo" alt="" className="h-8 max-w-[140px] object-contain" onError={() => setLogoFailed(true)} />}
            <span className="font-medium truncate">{data?.brand.name ?? ""}</span>
            {data && <span className="text-sm text-muted-foreground truncate">· {data.client.name}</span>}
          </div>
          <Button variant="ghost" size="sm" className="gap-1" onClick={doLogout} data-testid="button-portal-logout"><LogOut className="h-4 w-4" /> Sign out</Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        {isLoading && <Skeleton className="h-48" />}
        {error && <Card><CardContent className="py-10 text-center text-muted-foreground">{(error as Error).message}</CardContent></Card>}

        {data && !openId && (
          <>
            <div>
              <h1 className="text-2xl md:text-3xl font-semibold">{data.client.name} carbon portal</h1>
              <p className="text-muted-foreground mt-1">Your greenhouse gas inventories prepared by {data.brand.name}, the reports, and anything they need from you.</p>
            </div>

            {data.tasks.length > 0 && (
              <Card className="border-amber-300 dark:border-amber-900">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2"><ClipboardList className="h-4 w-4" /> {data.tasks.length} request{data.tasks.length === 1 ? "" : "s"} for you</CardTitle>
                  <CardDescription>{data.brand.name} needs this information to finish your inventory.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.tasks.map((t) => (
                    <a key={t.id} href={t.link} className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm hover:bg-muted/40" data-testid={`portal-task-${t.id}`}>
                      <div className="flex-1 min-w-[200px]">
                        <p className="font-medium">{t.title}</p>
                        <p className="text-xs text-muted-foreground">{t.projectName}{t.dueDate ? ` · due ${new Date(t.dueDate).toLocaleDateString(undefined, { timeZone: "UTC" })}` : ""}</p>
                      </div>
                      <span className="text-primary text-sm">Answer →</span>
                    </a>
                  ))}
                </CardContent>
              </Card>
            )}

            <div className="space-y-3">
              <h2 className="text-lg font-medium">Inventories</h2>
              {data.inventories.length === 0 && <p className="text-sm text-muted-foreground">No inventories have been shared yet.</p>}
              {data.inventories.map((inv, i) => {
                const prev = data.inventories[i + 1];
                const delta = prev && prev.totalMarketT > 0 ? ((inv.totalMarketT - prev.totalMarketT) / prev.totalMarketT) * 100 : null;
                return (
                  <Card key={inv.id} className="hover:bg-muted/30 transition-colors cursor-pointer" onClick={() => setOpenId(inv.id)} data-testid={`portal-inventory-${inv.id}`}>
                    <CardContent className="py-4 flex flex-wrap items-center gap-4">
                      <div className="flex-1 min-w-[220px]">
                        <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{inv.name}</span>{inv.signedOff && <Badge variant="outline" className="gap-1"><CheckCircle2 className="h-3 w-3" /> Signed off</Badge>}</div>
                        <p className="text-xs text-muted-foreground">{inv.periodStart} to {inv.periodEnd}</p>
                      </div>
                      <div className="ml-auto text-right">
                        <p className="text-xl font-semibold tabular-nums">{inv.entryCount ? `${fmt(inv.totalMarketT)} t` : "In progress"}</p>
                        {delta != null && inv.entryCount > 0 && (
                          <p className={`text-xs inline-flex items-center gap-1 ${delta <= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
                            {delta <= 0 ? <TrendingDown className="h-3 w-3" /> : <TrendingUp className="h-3 w-3" />}{delta >= 0 ? "+" : ""}{delta.toFixed(1)}% vs previous
                          </p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </>
        )}

        {openId && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button variant="ghost" size="sm" className="gap-1 -ml-2" onClick={() => setOpenId(null)}><ArrowLeft className="h-4 w-4" /> All inventories</Button>
              <div className="flex flex-wrap gap-2">
                {FRAMEWORKS.map(([key, label]) => (
                  <Button key={key} size="sm" variant={key ? "outline" : "default"} className="gap-1" disabled={busyKey !== null} onClick={() => grabReport(key, label)}>
                    {key ? <FileText className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />} {busyKey === (key || "all") ? "Preparing…" : `${label} PDF`}
                  </Button>
                ))}
              </div>
            </div>
            {viewLoading && <Loader2 className="h-6 w-6 animate-spin" />}
            {view && <InventoryReportBody data={view} />}
          </div>
        )}
      </main>
    </div>
  );
}
