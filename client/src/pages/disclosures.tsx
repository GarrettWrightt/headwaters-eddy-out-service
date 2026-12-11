import { useEffect, useState } from "react";
import { useParams, Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileDown, ArrowLeft, Download, FileCheck2, Leaf, Trash2, Plus, CheckCircle2, AlertTriangle, CircleDashed, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { downloadFile } from "@/lib/download";
import type { Project, Scope2Instrument } from "@shared/schema";
import { scope2InstrumentTypes, instrumentQualityCriteria } from "@shared/schema";
import type { FrameworkDisclosure, InventorySummary, InstrumentAssessment } from "@shared/disclosure";
import { consolidationApproaches } from "@shared/disclosure";
import { SignoffPanel } from "@/components/signoff-panel";

type DisclosureResponse = { summary: InventorySummary; frameworks: FrameworkDisclosure[]; quality: { score: number | null; grade: string } };
type InstrumentRow = Scope2Instrument & { assessment: InstrumentAssessment };

const fmt = (n: number | null | undefined, d = 1) => (n == null ? "n/a" : n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: n !== 0 && Math.abs(n) < 10 ? Math.min(d, 2) : 0 }));
const NONE = "__none__";

const STATUS: Record<string, { label: string; icon: typeof CheckCircle2; className: string }> = {
  ready: { label: "Ready", icon: CheckCircle2, className: "text-primary" },
  review: { label: "Review", icon: AlertTriangle, className: "text-amber-600" },
  missing: { label: "Missing", icon: AlertTriangle, className: "text-red-600" },
  optional: { label: "Optional", icon: CircleDashed, className: "text-muted-foreground" },
};

function ProfileCard({ project, editable }: { project: Project; editable: boolean }) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    revenue: project.revenue?.toString() ?? "", revenueCurrency: project.revenueCurrency || "USD",
    employeeCount: project.employeeCount?.toString() ?? "", floorArea: project.floorArea?.toString() ?? "",
    floorAreaUnit: project.floorAreaUnit || "m2", consolidationApproach: project.consolidationApproach || "",
    baselineYear: project.baselineYear ?? "", recalcThresholdPct: String(project.recalcThresholdPct ?? 5),
  });
  useEffect(() => {
    setForm({
      revenue: project.revenue?.toString() ?? "", revenueCurrency: project.revenueCurrency || "USD",
      employeeCount: project.employeeCount?.toString() ?? "", floorArea: project.floorArea?.toString() ?? "",
      floorAreaUnit: project.floorAreaUnit || "m2", consolidationApproach: project.consolidationApproach || "",
      baselineYear: project.baselineYear ?? "", recalcThresholdPct: String(project.recalcThresholdPct ?? 5),
    });
  }, [project.id, project.revenue, project.employeeCount, project.floorArea, project.consolidationApproach, project.baselineYear, project.recalcThresholdPct]);
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));
  const save = useMutation({
    mutationFn: async () => (await apiRequest("PATCH", `/api/projects/${project.id}`, {
      revenue: num(form.revenue), revenueCurrency: form.revenueCurrency.toUpperCase().slice(0, 3) || "USD",
      employeeCount: num(form.employeeCount), floorArea: num(form.floorArea), floorAreaUnit: form.floorAreaUnit,
      consolidationApproach: form.consolidationApproach || null, baselineYear: form.baselineYear || null,
      recalcThresholdPct: num(form.recalcThresholdPct) ?? 5,
    })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", project.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", project.id, "disclosures"] });
      toast({ title: "Organisation profile saved" });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }), disabled: !editable });
  return (
    <Card data-testid="card-org-profile">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Organisation profile</CardTitle>
        <p className="text-xs text-muted-foreground">Used for intensity metrics (per revenue, employee and floor area) and the boundary statement.</p>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5"><Label>Annual revenue</Label><Input inputMode="decimal" placeholder="e.g. 4500000" {...field("revenue")} data-testid="input-revenue" /></div>
        <div className="space-y-1.5"><Label>Currency</Label><Input maxLength={3} {...field("revenueCurrency")} /></div>
        <div className="space-y-1.5"><Label>Employees (FTE)</Label><Input inputMode="numeric" {...field("employeeCount")} data-testid="input-employees" /></div>
        <div className="space-y-1.5"><Label>Base year</Label><Input maxLength={4} placeholder="e.g. 2024" {...field("baselineYear")} /></div>
        <div className="space-y-1.5"><Label title="A change larger than this, after sign-off, triggers a base-year recalculation flag">Recalculation threshold (%)</Label><Input inputMode="decimal" {...field("recalcThresholdPct")} data-testid="input-recalc-threshold" /></div>
        <div className="space-y-1.5"><Label>Floor area</Label><Input inputMode="decimal" {...field("floorArea")} /></div>
        <div className="space-y-1.5">
          <Label>Area unit</Label>
          <Select value={form.floorAreaUnit} onValueChange={(v) => setForm({ ...form, floorAreaUnit: v })} disabled={!editable}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="m2">m²</SelectItem><SelectItem value="ft2">ft²</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Consolidation approach</Label>
          <Select value={form.consolidationApproach || NONE} onValueChange={(v) => setForm({ ...form, consolidationApproach: v === NONE ? "" : v })} disabled={!editable}>
            <SelectTrigger data-testid="select-consolidation"><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not set</SelectItem>
              {Object.entries(consolidationApproaches).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {editable && <div className="sm:col-span-2 lg:col-span-4 flex justify-end"><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending} data-testid="button-save-profile">{save.isPending ? "Saving…" : "Save profile"}</Button></div>}
      </CardContent>
    </Card>
  );
}

const emptyInstrument = { type: "unbundled_certificate", description: "", mwh: "", emissionFactor: "0", market: "", vintage: "", certificateReference: "", quality: {} as Record<string, boolean> };

function InstrumentsCard({ projectId, editable }: { projectId: string; editable: boolean }) {
  const { toast } = useToast();
  const { data: rows = [] } = useQuery<InstrumentRow[]>({ queryKey: ["/api/projects", projectId, "instruments"] });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyInstrument);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "instruments"] });
    queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "disclosures"] });
  };
  const add = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/instruments`, {
      ...form, mwh: Number(form.mwh), emissionFactor: Number(form.emissionFactor || 0),
      market: form.market || null, vintage: form.vintage || null, certificateReference: form.certificateReference || null,
    })).json(),
    onSuccess: () => { refresh(); setForm(emptyInstrument); setOpen(false); toast({ title: "Instrument added" }); },
    onError: (e: Error) => toast({ title: "Could not add instrument", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/projects/${projectId}/instruments/${id}`),
    onSuccess: refresh,
    onError: (e: Error) => toast({ title: "Could not remove", description: e.message, variant: "destructive" }),
  });
  return (
    <Card data-testid="card-instruments">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><Leaf className="h-4 w-4 text-primary" /> Renewable electricity and contracts</CardTitle>
        <p className="text-xs text-muted-foreground">
          Certificates, power purchase agreements, green tariffs and supplier-specific rates set market-based Scope 2.
          An instrument counts only if it meets every quality criterion below.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No instruments recorded. Market-based Scope 2 then uses the grid average for all electricity.</p>}
        {rows.map((r) => (
          <div key={r.id} className="rounded-md border p-3 text-sm" data-testid="row-instrument">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{r.description}</span>
              <div className="flex items-center gap-2">
                <Badge variant={r.assessment.qualifies ? "secondary" : "outline"}>{r.assessment.qualifies ? "Counts toward market-based" : "Does not qualify"}</Badge>
                {editable && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => remove.mutate(r.id)} aria-label="Remove instrument"><Trash2 className="h-3.5 w-3.5" /></Button>}
              </div>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {scope2InstrumentTypes[r.type as keyof typeof scope2InstrumentTypes] ?? r.type} · {fmt(r.mwh, 3)} MWh · {r.emissionFactor} kgCO2e/kWh
              {r.market ? ` · ${r.market}` : ""}{r.vintage ? ` · vintage ${r.vintage}` : ""}
            </p>
            {!r.assessment.qualifies && <p className="mt-1 text-xs text-amber-700">Missing: {r.assessment.failedCriteria.join("; ")}</p>}
          </div>
        ))}
        {editable && !open && <Button size="sm" variant="outline" className="gap-1" onClick={() => setOpen(true)} data-testid="button-add-instrument"><Plus className="h-4 w-4" /> Add instrument</Button>}
        {open && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v, emissionFactor: v === "supplier_specific" ? form.emissionFactor : "0" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(scope2InstrumentTypes).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Description</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Green-e RECs, Wyoming wind, 2026" /></div>
              <div className="space-y-1.5"><Label>Electricity covered (MWh)</Label><Input inputMode="decimal" value={form.mwh} onChange={(e) => setForm({ ...form, mwh: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Emission rate (kgCO2e/kWh)</Label><Input inputMode="decimal" value={form.emissionFactor} onChange={(e) => setForm({ ...form, emissionFactor: e.target.value })} disabled={form.type !== "supplier_specific"} /></div>
              <div className="space-y-1.5"><Label>Market (country or grid)</Label><Input value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value })} placeholder="e.g. US, WECC" /></div>
              <div className="space-y-1.5"><Label>Vintage</Label><Input value={form.vintage} onChange={(e) => setForm({ ...form, vintage: e.target.value })} placeholder="e.g. 2026" /></div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Certificate or contract reference</Label><Input value={form.certificateReference} onChange={(e) => setForm({ ...form, certificateReference: e.target.value })} /></div>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Quality criteria (GHG Protocol Scope 2)</p>
              {Object.entries(instrumentQualityCriteria).map(([k, label]) => (
                <label key={k} className="flex items-start gap-2 text-sm">
                  <Checkbox checked={!!form.quality[k]} onCheckedChange={(c) => setForm({ ...form, quality: { ...form.quality, [k]: c === true } })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => { setOpen(false); setForm(emptyInstrument); }}>Cancel</Button>
              <Button size="sm" onClick={() => add.mutate()} disabled={add.isPending || !form.description || !form.mwh} data-testid="button-save-instrument">Save instrument</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function FrameworkTable({ fw, projectId, projectName }: { fw: FrameworkDisclosure; projectId: string; projectName: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"pdf" | "csv" | null>(null);
  const safe = projectName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "project";
  const grab = async (kind: "pdf" | "csv") => {
    setBusy(kind);
    try {
      await downloadFile(`/api/projects/${projectId}/disclosures.${kind}?framework=${fw.key}`, `${safe}-${fw.key}-disclosure.${kind}`);
    } catch (e) {
      toast({ title: `Couldn't download the ${kind.toUpperCase()}`, description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-xs text-muted-foreground">{fw.scopeNote}</p>
        <div className="flex gap-2">
          <Button size="sm" className="gap-1" data-testid={`button-pdf-${fw.key}`} disabled={busy !== null} onClick={() => grab("pdf")}><FileDown className="h-4 w-4" /> {busy === "pdf" ? "Preparing…" : "PDF"}</Button>
          <Button size="sm" variant="outline" className="gap-1" disabled={busy !== null} onClick={() => grab("csv")}><Download className="h-4 w-4" /> CSV</Button>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Progress value={fw.readiness * 100} className="h-2 max-w-xs" />
        <span className="text-sm">{Math.round(fw.readiness * 100)}% of required datapoints ready</span>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="p-2">Datapoint</th><th className="p-2">Value</th><th className="p-2">Status</th><th className="p-2">Note</th></tr>
          </thead>
          <tbody>
            {fw.datapoints.map((d) => {
              const st = STATUS[d.status];
              const Icon = st.icon;
              return (
                <tr key={d.id} className="border-t align-top" data-testid={`row-datapoint-${d.id}`}>
                  <td className="p-2">{d.label}{d.required ? "" : <span className="text-xs text-muted-foreground"> (optional)</span>}</td>
                  <td className="p-2 font-medium">{d.value == null || d.value === "" ? "–" : typeof d.value === "number" ? fmt(d.value, 3) : d.value} {d.value != null && d.unit ? <span className="text-xs font-normal text-muted-foreground">{d.unit}</span> : null}</td>
                  <td className={`p-2 ${st.className}`}><span className="flex items-center gap-1"><Icon className="h-3.5 w-3.5" />{st.label}</span></td>
                  <td className="p-2 text-xs text-muted-foreground">{d.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Disclosures() {
  const { id } = useParams<{ id: string }>();
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const [downloadingAll, setDownloadingAll] = useState<"pdf" | "csv" | null>(null);
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const { data, isLoading } = useQuery<DisclosureResponse>({ queryKey: ["/api/projects", id, "disclosures"] });
  const editable = Boolean(canWrite && project && !project.lockedAt);

  const downloadAll = async (kind: "pdf" | "csv") => {
    const safe = (project?.name ?? "project").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "project";
    setDownloadingAll(kind);
    try {
      await downloadFile(`/api/projects/${id}/disclosures.${kind}`, `${safe}-all-frameworks-disclosure.${kind}`);
    } catch (e) {
      toast({ title: `Couldn't download the ${kind.toUpperCase()}`, description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDownloadingAll(null);
    }
  };

  if (isLoading || !project || !data) return <div className="p-8 space-y-4"><Skeleton className="h-10 w-80" /><Skeleton className="h-64 w-full" /></div>;
  const s = data.summary;
  const tiles = [
    { label: "Scope 1", value: s.scope1T },
    { label: "Scope 2 (location / market)", value: null, text: `${fmt(s.scope2.locationT)} / ${fmt(s.scope2.marketT)}` },
    { label: "Scope 3", value: s.scope3T },
    { label: "Total (location-based)", value: s.totalLocationT },
  ];

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      {project && <InventoryStepper project={project} />}
      <div className="flex items-start gap-3">
        <Link href={`/projects/${id}`}><Button variant="ghost" size="icon" aria-label="Back to project"><ArrowLeft className="h-4 w-4" /></Button></Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2" data-testid="text-disclosures-title"><FileCheck2 className="h-7 w-7 text-primary" /> Disclosure center</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{project.name} · {s.period.start} to {s.period.end}{s.location ? ` · ${s.location}` : ""}</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button className="gap-1" data-testid="button-download-all-pdf" disabled={downloadingAll !== null} onClick={() => downloadAll("pdf")}><FileDown className="h-4 w-4" /> {downloadingAll === "pdf" ? "Preparing…" : "All frameworks (PDF)"}</Button>
          <Button variant="outline" className="gap-1" data-testid="button-download-all" disabled={downloadingAll !== null} onClick={() => downloadAll("csv")}><Download className="h-4 w-4" /> CSV</Button>
        </div>
      </div>

      <SignoffPanel project={project} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label}><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className="text-2xl font-semibold">{t.text ?? fmt(t.value)}<span className="ml-1 text-sm font-normal text-muted-foreground">tCO2e</span></p>
          </CardContent></Card>
        ))}
      </div>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        Intensity: {s.intensity.perRevenue ? `${fmt(s.intensity.perRevenue.location, 2)} ${s.intensity.perRevenue.unit}` : "add revenue"}
        {s.intensity.perEmployee ? ` · ${fmt(s.intensity.perEmployee.location, 2)} tCO2e per employee` : ""}
        {s.intensity.perFloorArea ? ` · ${fmt(s.intensity.perFloorArea.location, 4)} ${s.intensity.perFloorArea.unit}` : ""}
        {data.quality.score != null ? ` · Data quality ${data.quality.score.toFixed(1)}/5 (${data.quality.grade})` : ""}
      </p>
      {s.scope2.notes.length > 0 && <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{s.scope2.notes.map((n, i) => <p key={i}>{n}</p>)}</div>}

      <ProfileCard project={project} editable={editable} />
      <InstrumentsCard projectId={id} editable={editable} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Framework datapoints</CardTitle>
          <p className="text-xs text-muted-foreground">One inventory, mapped to each framework's greenhouse gas and energy datapoints. Narrative disclosures (governance, strategy, transition plans) are outside this checklist. Confirm requirements with your adviser or assurance provider.</p>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue={data.frameworks[0]?.key}>
            <TabsList className="flex h-auto flex-wrap justify-start">
              {data.frameworks.map((f) => (
                <TabsTrigger key={f.key} value={f.key} data-testid={`tab-framework-${f.key}`}>
                  {f.name.split(" (")[0]} <span className="ml-1 text-xs text-muted-foreground">{Math.round(f.readiness * 100)}%</span>
                </TabsTrigger>
              ))}
            </TabsList>
            {data.frameworks.map((f) => <TabsContent key={f.key} value={f.key} className="pt-3"><FrameworkTable fw={f} projectId={id} projectName={project.name} /></TabsContent>)}
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
