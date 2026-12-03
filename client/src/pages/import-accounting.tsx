import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, BookOpen, CheckCircle2, FileSpreadsheet, Info, Loader2, Search, Upload } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { FactorSearchDialog } from "@/components/factor-search-dialog";
import type { EmissionFactor, Project } from "@shared/schema";
import { detectColumns, findSpendFactor, groupLedger, type LedgerColumns, type LedgerGroup, type SpendAction } from "@shared/spend-categorizer";

const NONE = "__none";
const COLUMN_LABELS: Array<[keyof LedgerColumns, string, boolean]> = [
  ["account", "Account / category", true],
  ["amount", "Amount", false],
  ["debit", "Debit", false],
  ["credit", "Credit", false],
  ["description", "Description / memo", false],
  ["vendor", "Vendor / payee", false],
  ["date", "Date", false],
];
const ACTION_LABEL: Record<SpendAction, string> = { spend: "Import as spend", activity: "Enter as activity", exclude: "Exclude", review: "Needs review" };
const CATEGORY_LABEL: Record<string, string> = {
  cat1_purchased_goods: "Cat 1 Purchased goods & services",
  cat2_capital_goods: "Cat 2 Capital goods",
  cat4_upstream_transport: "Cat 4 Upstream transport",
  cat5_waste: "Cat 5 Waste",
  cat6_business_travel: "Cat 6 Business travel",
  cat8_upstream_leased: "Cat 8 Upstream leased assets",
  purchased_electricity: "Scope 2 Electricity",
  stationary_combustion: "Scope 1 Stationary combustion",
  mobile_combustion: "Scope 1 Mobile combustion",
};
const usd = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });

interface Decision { include: boolean; factorId?: string; scopeCategory: string }

/**
 * Accounting import: upload a general-ledger or expense export (QuickBooks,
 * Xero, or any CSV), group spend by account, review the suggested treatment
 * for each account, and create one spend-based Scope 3 entry per account.
 */
export default function ImportAccounting() {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const { data: projects = [] } = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const { data: factors = [] } = useQuery<EmissionFactor[]>({ queryKey: ["/api/emission-factors"] });
  const [projectId, setProjectId] = useState("");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [cols, setCols] = useState<LedgerColumns>({});
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [searchFor, setSearchFor] = useState<string | null>(null);
  const [done, setDone] = useState<{ imported: number; projectId: string } | null>(null);

  const project = projects.find((p) => String(p.id) === projectId);
  const factorById = useMemo(() => new Map(factors.map((f) => [String(f.id), f])), [factors]);
  const { groups, skippedRows } = useMemo(() => (cols.account && (cols.amount || cols.debit || cols.credit) ? groupLedger(rows, cols) : { groups: [] as LedgerGroup[], skippedRows: 0 }), [rows, cols]);

  // Defaults per account come from the suggestion; the user's edits override them.
  const decisionFor = (g: LedgerGroup): Decision => {
    const saved = decisions[g.account];
    if (saved) return saved;
    const f = findSpendFactor(factors, g.suggestion.factorPrefix);
    return { include: g.suggestion.action === "spend" && g.total > 0 && !!f, factorId: f ? String(f.id) : undefined, scopeCategory: g.suggestion.scope === 3 ? g.suggestion.scopeCategory : "cat1_purchased_goods" };
  };
  const setDecision = (g: LedgerGroup, patch: Partial<Decision>) => setDecisions((d) => ({ ...d, [g.account]: { ...decisionFor(g), ...patch } }));

  const selected = groups.filter((g) => { const d = decisionFor(g); return d.include && d.factorId && g.total > 0; });
  const estimateKg = (g: LedgerGroup) => { const f = factorById.get(decisionFor(g).factorId ?? ""); return f ? g.total * Number(f.co2eFactor ?? 0) : 0; };
  const totals = useMemo(() => {
    const t = { spend: 0, activity: 0, exclude: 0, review: 0 } as Record<SpendAction, number>;
    for (const g of groups) t[g.suggestion.action] += Math.max(g.total, 0);
    return t;
  }, [groups]);
  const selectedTonnes = selected.reduce((s, g) => s + estimateKg(g), 0) / 1000;

  const loadFile = (file: File) => {
    setFileName(file.name); setDone(null); setDecisions({});
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = /\.(xlsx|xls)$/i.test(file.name)
          ? XLSX.read(new Uint8Array(ev.target?.result as ArrayBuffer), { type: "array" })
          : XLSX.read(ev.target?.result as string, { type: "string" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", raw: false });
        // QuickBooks reports put a title block above the header row: use the first row with 3+ filled cells.
        const headerIdx = aoa.findIndex((r) => r.filter((c) => String(c).trim()).length >= 3);
        if (headerIdx < 0) throw new Error("no header");
        const hdr = aoa[headerIdx].map((c) => String(c).trim());
        const body = aoa.slice(headerIdx + 1).map((r) => Object.fromEntries(hdr.map((h, i) => [h, r[i] ?? ""])));
        setHeaders(hdr.filter(Boolean)); setRows(body); setCols(detectColumns(hdr));
      } catch {
        toast({ title: "Couldn't read file", description: "Upload a CSV or Excel export with a header row.", variant: "destructive" });
      }
    };
    if (/\.(xlsx|xls)$/i.test(file.name)) reader.readAsArrayBuffer(file); else reader.readAsText(file);
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      const entries = selected.map((g) => {
        const d = decisionFor(g);
        const period = g.firstDate && g.lastDate ? ` Transactions ${g.firstDate} to ${g.lastDate}.` : "";
        return {
          projectId,
          scope: 3,
          scopeCategory: d.scopeCategory,
          description: `${g.account} (spend-based)`,
          activityData: String(g.total),
          activityUnit: "USD",
          emissionFactorId: d.factorId,
          dataQuality: "calculated",
          evidenceReference: fileName,
          notes: `Imported from accounting ledger: ${g.lines} line(s) netted.${period} Spend factor in 2024 USD purchaser prices; replace with supplier or activity data where available. ${g.suggestion.reason}`,
        };
      });
      const res = await apiRequest("POST", "/api/emission-entries/bulk", { entries });
      return res.json() as Promise<{ imported: number; errors?: unknown[] }>;
    },
    onSuccess: (data) => {
      for (const key of [["/api/projects"], ["/api/projects", projectId], ["/api/emission-entries"], ["/api/projects", projectId, "data-quality"]]) queryClient.invalidateQueries({ queryKey: key });
      setDone({ imported: data.imported, projectId });
      toast({ title: `Imported ${data.imported} spend entries`, description: data.errors?.length ? `${data.errors.length} could not be imported.` : undefined });
    },
    onError: (e: Error) => toast({ title: "Import failed", description: e.message, variant: "destructive" }),
  });

  const searchGroup = groups.find((g) => g.account === searchFor);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <Link href="/import" className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Import data</Link>
        <h1 className="text-2xl font-semibold mt-2 flex items-center gap-2"><BookOpen className="h-6 w-6 text-primary" /> Accounting import</h1>
        <p className="text-muted-foreground mt-1 max-w-3xl">
          Upload a general ledger, profit and loss detail, or expense export from QuickBooks, Xero or any accounting tool.
          Headwaters groups spend by account, suggests a Scope 3 category and spend factor for each, and tells you why.
          You confirm each account before anything is created.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">1. Choose a project and upload</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger data-testid="select-accounting-project"><SelectValue placeholder="Select project" /></SelectTrigger>
            <SelectContent>{projects.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}</SelectContent>
          </Select>
          <label className="flex items-center justify-center gap-2 rounded-md border border-dashed px-4 py-2 text-sm cursor-pointer hover:bg-muted/50">
            {fileName ? <><FileSpreadsheet className="h-4 w-4" /> {fileName} ({rows.length} rows)</> : <><Upload className="h-4 w-4" /> Upload CSV or Excel</>}
            <input type="file" accept=".csv,.txt,.xlsx,.xls" className="hidden" disabled={!canWrite} onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} data-testid="input-accounting-file" />
          </label>
          {project?.lockedAt && <p className="text-sm text-destructive md:col-span-2">This project is signed off and locked. Reopen it before importing.</p>}
        </CardContent>
      </Card>

      {headers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Check the columns</CardTitle>
            <CardDescription>Headwaters matched these automatically. Use Amount, or Debit and Credit; credits and refunds net out within each account.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {COLUMN_LABELS.map(([key, label, required]) => (
              <div key={key} className="space-y-1">
                <p className="text-xs font-medium">{label}{required && " *"}</p>
                <Select value={cols[key] ?? NONE} onValueChange={(v) => setCols((c) => ({ ...c, [key]: v === NONE ? undefined : v }))}>
                  <SelectTrigger className="h-8 text-xs" data-testid={`select-col-${key}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not used</SelectItem>
                    {headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {groups.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">3. Review each account</CardTitle>
            <CardDescription>
              {groups.length} accounts{skippedRows ? `, ${skippedRows} rows skipped (no account or amount)` : ""}.
              Spend suggested for import {usd(totals.spend)}; better as activity data {usd(totals.activity)}; excluded {usd(totals.exclude)}; needs review {usd(totals.review)}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {groups.map((g) => {
              const d = decisionFor(g);
              const f = factorById.get(d.factorId ?? "");
              const kg = estimateKg(g);
              return (
                <div key={g.account} className={`rounded-md border p-3 ${d.include ? "bg-primary/5 border-primary/30" : ""}`} data-testid={`row-account-${g.account}`}>
                  <div className="flex flex-wrap items-start gap-3">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={d.include} disabled={!f || g.total <= 0} onChange={(e) => setDecision(g, { include: e.target.checked })} aria-label={`Import ${g.account}`} />
                    <div className="flex-1 min-w-[220px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{g.account}</span>
                        <Badge variant={g.suggestion.action === "spend" ? "default" : g.suggestion.action === "exclude" ? "outline" : "secondary"}>{ACTION_LABEL[g.suggestion.action]}</Badge>
                        <span className="text-xs text-muted-foreground">{g.lines} lines</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 flex gap-1"><Info className="h-3 w-3 mt-0.5 shrink-0" />{g.suggestion.reason}</p>
                      {g.vendors.length > 0 && <p className="text-xs text-muted-foreground mt-1 truncate">Vendors: {g.vendors.slice(0, 5).join(", ")}</p>}
                    </div>
                    <div className="text-right min-w-[110px]">
                      <div className="font-medium tabular-nums">{usd(g.total)}</div>
                      {f && g.total > 0 && <div className="text-xs text-muted-foreground tabular-nums">≈ {(kg / 1000).toFixed(2)} tCO2e</div>}
                    </div>
                  </div>
                  <div className="mt-2 ml-7 flex flex-wrap items-center gap-2">
                    <Select value={d.scopeCategory} onValueChange={(v) => setDecision(g, { scopeCategory: v })}>
                      <SelectTrigger className="h-8 w-[240px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>{Object.entries(CATEGORY_LABEL).filter(([k]) => k.startsWith("cat")).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                    </Select>
                    <Button variant="outline" size="sm" className="h-8 text-xs gap-1 max-w-[420px]" onClick={() => setSearchFor(g.account)}>
                      <Search className="h-3 w-3" /> <span className="truncate">{f ? f.activityType : "Choose a spend factor"}</span>
                    </Button>
                    {f && <span className="text-xs text-muted-foreground">{Number(f.co2eFactor).toFixed(3)} {f.unit}</span>}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {groups.length > 0 && (
        <Card className="sticky bottom-4 shadow-lg">
          <CardContent className="py-4 flex flex-wrap items-center justify-between gap-3">
            {done ? (
              <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4 text-primary" /> Imported {done.imported} entries. <Link href={`/projects/${done.projectId}`} className="underline">Open the project</Link></p>
            ) : (
              <p className="text-sm"><strong>{selected.length}</strong> accounts selected, {usd(selected.reduce((s, g) => s + g.total, 0))} spend, about <strong>{selectedTonnes.toFixed(1)} tCO2e</strong>.</p>
            )}
            <Button disabled={!canWrite || !projectId || !selected.length || importMutation.isPending || !!project?.lockedAt} onClick={() => importMutation.mutate()} data-testid="button-import-accounting">
              {importMutation.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Create {selected.length} entries
            </Button>
          </CardContent>
        </Card>
      )}

      <FactorSearchDialog
        open={!!searchFor}
        onOpenChange={(o) => !o && setSearchFor(null)}
        initialScope={3}
        initialUnit="USD"
        onSelect={(factor) => { if (searchGroup) setDecision(searchGroup, { factorId: String(factor.id), include: searchGroup.total > 0 }); setSearchFor(null); }}
      />
    </div>
  );
}
