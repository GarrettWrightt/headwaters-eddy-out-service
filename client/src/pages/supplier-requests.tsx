import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Check, Copy, Globe, Loader2, Mail, Network, Plus, Search, Send, Truck, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { EmissionEntry, Project, SupplierRequest } from "@shared/schema";
import type { SupplierAllocation } from "@shared/supplier-data";

type Row = SupplierRequest & { link: string; allocation: SupplierAllocation | null };
const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "outline" }> = {
  sent: { label: "Waiting for supplier", variant: "secondary" },
  responded: { label: "Responded", variant: "default" },
  applied: { label: "In inventory", variant: "outline" },
  cancelled: { label: "Cancelled", variant: "outline" },
};
const CATEGORIES: Record<string, string> = {
  cat1_purchased_goods: "Cat 1 Purchased goods & services",
  cat2_capital_goods: "Cat 2 Capital goods",
  cat4_upstream_transport: "Cat 4 Upstream transport",
  cat5_waste: "Cat 5 Waste",
  cat6_business_travel: "Cat 6 Business travel",
  cat8_upstream_leased: "Cat 8 Upstream leased assets",
};
const t = (kg: number) => (kg / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 });

/**
 * Supplier engagement: request primary data from suppliers, track who has
 * answered, and swap spend-based estimates for supplier-specific figures.
 */
export default function SupplierRequests() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = ["/api/projects", id, "supplier-requests"];
  const { data: project } = useQuery<Project>({ queryKey: ["/api/projects", id] });
  const { data: rows = [], isLoading } = useQuery<Row[]>({ queryKey: key });
  const { data: entries = [] } = useQuery<EmissionEntry[]>({ queryKey: ["/api/projects", id, "entries"] });
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  // Spend-based Scope 3 entries are the ones supplier data should replace, largest first.
  const spendEntries = entries
    .filter((e) => e.scope === 3 && /^(USD|EUR|GBP|CAD|AUD)$/i.test(e.activityUnit ?? ""))
    .sort((a, b) => (b.totalCo2e ?? 0) - (a.totalCo2e ?? 0));
  const scope3Total = entries.filter((e) => e.scope === 3).reduce((s, e) => s + (e.totalCo2e ?? 0), 0);
  const spendTotal = spendEntries.reduce((s, e) => s + (e.totalCo2e ?? 0), 0);
  const replacedIds = new Set(rows.filter((r) => r.status !== "cancelled").map((r) => r.replacesEntryId).filter(Boolean));
  const counts = rows.reduce((c, r) => ({ ...c, [r.status]: (c[r.status] ?? 0) + 1 }), {} as Record<string, number>);

  const invalidate = () => {
    for (const k of [key, ["/api/projects", id, "entries"], ["/api/projects", id], ["/api/projects", id, "data-quality"], ["/api/projects", id, "disclosures"]]) queryClient.invalidateQueries({ queryKey: k });
  };
  const act = useMutation({
    mutationFn: async ({ row, action }: { row: Row; action: "apply" | "cancel" }) => (await apiRequest("POST", `/api/supplier-requests/${row.id}/${action}`, {})).json(),
    onSuccess: (_d, { action, row }) => { invalidate(); toast({ title: action === "apply" ? `${row.supplierName} data added to the inventory` : "Request cancelled" }); },
    onError: (e: Error) => toast({ title: "Action failed", description: e.message, variant: "destructive" }),
  });

  const copy = async (row: Row) => {
    try { await navigator.clipboard.writeText(row.link); setCopied(row.id); setTimeout(() => setCopied(null), 1500); } catch { toast({ title: "Copy this link", description: row.link }); }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <Link href={`/projects/${id}`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {project?.name ?? "Project"}</Link>
        <div className="flex flex-wrap items-end justify-between gap-3 mt-2">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2"><Truck className="h-6 w-6 text-primary" /> Supplier data</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl">
              Ask suppliers for their real emissions. They answer through a link, no account needed, using the VSME basic module.
              Their figures replace your spend-based estimates and raise your data quality score.
            </p>
          </div>
          {canWrite && <Button onClick={() => setOpen(true)} className="gap-1" disabled={!!project?.lockedAt} data-testid="button-new-supplier-request"><Plus className="h-4 w-4" /> Request data</Button>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Spend-based Scope 3" value={`${t(spendTotal)} t`} sub={scope3Total ? `${Math.round((spendTotal / scope3Total) * 100)}% of Scope 3` : "No Scope 3 yet"} />
        <Stat label="Waiting" value={String(counts.sent ?? 0)} sub="requests sent" />
        <Stat label="Ready to apply" value={String(counts.responded ?? 0)} sub="responses received" />
        <Stat label="In inventory" value={String(counts.applied ?? 0)} sub="supplier-specific" />
      </div>

      {spendEntries.filter((e) => !replacedIds.has(e.id)).length > 0 && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Largest estimates to replace</CardTitle>
            <CardDescription>Ask the suppliers behind these spend-based entries first; they carry the most uncertainty.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {spendEntries.filter((e) => !replacedIds.has(e.id)).slice(0, 5).map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate">{e.description}</span>
                <span className="flex items-center gap-3 shrink-0">
                  <span className="tabular-nums text-muted-foreground">{t(e.totalCo2e ?? 0)} tCO2e</span>
                  <NewRequestButton projectId={id} entry={e} onDone={invalidate} disabled={!!project?.lockedAt} />
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <NetworkReuseCard projectId={id} onDone={invalidate} disabled={!!project?.lockedAt} />
      <NetworkSearchCard projectId={id} onDone={invalidate} disabled={!!project?.lockedAt} />

      <Card>
        <CardHeader><CardTitle className="text-base">Requests</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {isLoading && <Loader2 className="h-5 w-5 animate-spin" />}
          {!isLoading && rows.length === 0 && <p className="text-sm text-muted-foreground">No requests yet. Start with your largest suppliers by spend.</p>}
          {rows.map((r) => (
            <div key={r.id} className="rounded-md border p-3 space-y-2" data-testid={`row-supplier-${r.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.supplierName}</span>
                <Badge variant={STATUS[r.status]?.variant ?? "secondary"}>{STATUS[r.status]?.label ?? r.status}</Badge>
                <span className="text-xs text-muted-foreground">{CATEGORIES[r.scopeCategory] ?? r.scopeCategory}</span>
                {r.supplierEmail && <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Mail className="h-3 w-3" />{r.supplierEmail}</span>}
                {r.dueDate && r.status === "sent" && <span className="text-xs text-muted-foreground">due {new Date(r.dueDate).toLocaleDateString()}</span>}
                <span className="ml-auto flex gap-2">
                  {r.status === "sent" && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => copy(r)}>{copied === r.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} Copy link</Button>}
                  {r.status === "responded" && canWrite && r.allocation?.tco2e != null && (
                    <Button size="sm" className="h-8 gap-1" disabled={act.isPending || !!project?.lockedAt} onClick={() => act.mutate({ row: r, action: "apply" })} data-testid={`button-apply-${r.id}`}>
                      <Check className="h-3 w-3" /> {r.replacesEntryId ? "Replace estimate" : "Add to inventory"}
                    </Button>
                  )}
                  {(r.status === "sent" || r.status === "responded") && canWrite && <Button size="sm" variant="ghost" className="h-8" onClick={() => act.mutate({ row: r, action: "cancel" })} aria-label="Cancel request"><X className="h-3 w-3" /></Button>}
                </span>
              </div>
              {r.allocation && (
                <div className="text-sm">
                  {r.allocation.tco2e != null && <p><strong>{r.allocation.tco2e.toLocaleString(undefined, { maximumFractionDigits: 2 })} tCO2e</strong> attributable to you{(() => { const old = entries.find((e) => e.id === r.replacesEntryId); return old && r.status === "responded" ? `, versus ${t(old.totalCo2e ?? 0)} t from the spend estimate` : ""; })()}.</p>}
                  <p className="text-xs text-muted-foreground">{r.allocation.explanation}</p>
                  {r.allocation.warnings.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{r.allocation.warnings.join(" ")}</p>}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <RequestDialog open={open} onOpenChange={setOpen} projectId={id} spendEntries={spendEntries} onDone={invalidate} />
    </div>
  );
}

interface NetSupplier { id: string; name: string; reportingYear: number | null; thirdPartyVerified: boolean; timesApplied: number }

/** Reuse a supplier's saved answer on this project without asking again. */
function NetworkReuseCard({ projectId, onDone, disabled }: { projectId: string; onDone: () => void; disabled: boolean }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const { data } = useQuery<{ suppliers: NetSupplier[]; totalReuses: number }>({ queryKey: ["/api/supplier-network"] });
  const [picked, setPicked] = useState<NetSupplier | null>(null);
  const [spend, setSpend] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [category, setCategory] = useState("cat1_purchased_goods");
  const apply = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/supplier-network/${picked!.id}/apply`, { spend, spendCurrency: currency, scopeCategory: category })).json(),
    onSuccess: (r: { tco2e: number }) => {
      onDone(); queryClient.invalidateQueries({ queryKey: ["/api/supplier-network"] }); setPicked(null); setSpend("");
      toast({ title: `Added ${picked?.name}`, description: `${r.tco2e.toLocaleString(undefined, { maximumFractionDigits: 1 })} tCO2e allocated to this project.` });
    },
    onError: (e: Error) => toast({ title: "Could not apply", description: e.message, variant: "destructive" }),
  });
  if (!data || data.suppliers.length === 0) return null;
  return (
    <Card data-testid="card-supplier-network">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><Network className="h-4 w-4 text-primary" /> Reuse from your supplier network</CardTitle>
        <CardDescription>{data.suppliers.length} supplier{data.suppliers.length === 1 ? "" : "s"} have answered you before, reused {data.totalReuses} time{data.totalReuses === 1 ? "" : "s"}. Apply their figures here without asking again.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {data.suppliers.slice(0, 8).map((sp) => (
          <div key={sp.id} className="flex flex-wrap items-center gap-3 rounded-md border p-2.5 text-sm">
            <div className="flex-1 min-w-[180px]">
              <div className="flex items-center gap-2"><span className="font-medium">{sp.name}</span>{sp.thirdPartyVerified && <Badge variant="outline">Verified</Badge>}</div>
              <span className="text-xs text-muted-foreground">{sp.reportingYear ? `FY${sp.reportingYear} · ` : ""}used {sp.timesApplied}×</span>
            </div>
            {canWrite && <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setPicked(sp); setCategory("cat1_purchased_goods"); }} data-testid={`button-reuse-${sp.id}`}>Add to this project</Button>}
          </div>
        ))}
      </CardContent>
      <Dialog open={!!picked} onOpenChange={(o) => !o && setPicked(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add {picked?.name}</DialogTitle><DialogDescription>Your spend with this supplier allocates their emissions to this client.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <div className="space-y-1"><Label>Your annual spend</Label><Input type="number" min="0" value={spend} onChange={(e) => setSpend(e.target.value)} data-testid="input-network-spend" /></div>
              <div className="space-y-1"><Label>Currency</Label><Input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></div>
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CATEGORIES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPicked(null)}>Cancel</Button>
            <Button disabled={!spend || apply.isPending} onClick={() => apply.mutate()} data-testid="button-confirm-reuse">{apply.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

interface NetMatch { id: string; name: string; domain: string | null; reportingYear: number | null; thirdPartyVerified: boolean; timesApplied: number; hasScope3: boolean; isOwn: boolean }

/** Search the two-sided Headwaters network for a supplier that has already shared its figures. */
function NetworkSearchCard({ projectId, onDone, disabled }: { projectId: string; onDone: () => void; disabled: boolean }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(query), 400); return () => clearTimeout(t); }, [query]);
  const { data } = useQuery<{ matches: NetMatch[] }>({ queryKey: [`/api/supplier-network/search?name=${encodeURIComponent(debounced)}`], enabled: debounced.trim().length >= 2 });
  const { data: net } = useQuery<{ networkTotal: number }>({ queryKey: ["/api/supplier-network"] });
  const [picked, setPicked] = useState<NetMatch | null>(null);
  const [spend, setSpend] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [category, setCategory] = useState("cat1_purchased_goods");
  const apply = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/network-supplier/${picked!.id}/apply`, { spend, spendCurrency: currency, scopeCategory: category })).json(),
    onSuccess: (r: { tco2e: number }) => { onDone(); setPicked(null); setSpend(""); setQuery(""); toast({ title: `Added ${picked?.name}`, description: `${r.tco2e.toLocaleString(undefined, { maximumFractionDigits: 1 })} tCO2e from the Headwaters network.` }); },
    onError: (e: Error) => toast({ title: "Could not apply", description: e.message, variant: "destructive" }),
  });
  return (
    <Card data-testid="card-network-search">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><Globe className="h-4 w-4 text-primary" /> Headwaters supplier network</CardTitle>
        <CardDescription>{net?.networkTotal ? `${net.networkTotal.toLocaleString()} suppliers have shared verified data across the network. ` : ""}Search for a supplier; if they have shared their figures, apply them without sending a request.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a supplier by name" className="pl-8" data-testid="input-network-search" />
        </div>
        {debounced.length >= 2 && data?.matches.length === 0 && <p className="text-sm text-muted-foreground">No supplier in the network matches that name yet. Send a request and tick sharing to add them.</p>}
        {data?.matches.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-3 rounded-md border p-2.5 text-sm">
            <div className="flex-1 min-w-[180px]">
              <div className="flex items-center gap-2"><span className="font-medium">{m.name}</span>{m.thirdPartyVerified && <Badge variant="outline">Verified</Badge>}{m.hasScope3 && <Badge variant="secondary">incl. Scope 3</Badge>}{m.isOwn && <Badge variant="outline">Yours</Badge>}</div>
              <span className="text-xs text-muted-foreground">{m.domain ? `${m.domain} · ` : ""}{m.reportingYear ? `FY${m.reportingYear} · ` : ""}used {m.timesApplied}×</span>
            </div>
            {canWrite && <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setPicked(m); setCategory("cat1_purchased_goods"); }} data-testid={`button-netapply-${m.id}`}>Add to this project</Button>}
          </div>
        ))}
      </CardContent>
      <Dialog open={!!picked} onOpenChange={(o) => !o && setPicked(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add {picked?.name}</DialogTitle><DialogDescription>Confirm this is your supplier. Your spend allocates their shared emissions to this client.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <div className="space-y-1"><Label>Your annual spend</Label><Input type="number" min="0" value={spend} onChange={(e) => setSpend(e.target.value)} data-testid="input-netapply-spend" /></div>
              <div className="space-y-1"><Label>Currency</Label><Input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></div>
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CATEGORIES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPicked(null)}>Cancel</Button>
            <Button disabled={!spend || apply.isPending} onClick={() => apply.mutate()} data-testid="button-confirm-netapply">{apply.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card><CardContent className="py-4"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{sub}</p></CardContent></Card>
  );
}

function NewRequestButton({ projectId, entry, onDone, disabled }: { projectId: string; entry: EmissionEntry; onDone: () => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className="h-7 gap-1" disabled={disabled} onClick={() => setOpen(true)}><Send className="h-3 w-3" /> Ask supplier</Button>
      <RequestDialog open={open} onOpenChange={setOpen} projectId={projectId} spendEntries={[entry]} preset={entry} onDone={onDone} />
    </>
  );
}

function RequestDialog({ open, onOpenChange, projectId, spendEntries, preset, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; projectId: string; spendEntries: EmissionEntry[]; preset?: EmissionEntry; onDone: () => void;
}) {
  const { toast } = useToast();
  const blank = () => ({
    supplierName: preset ? preset.description.replace(/\s*\(spend-based\)\s*$/i, "") : "",
    supplierEmail: "", spend: preset ? String(preset.activityData ?? "") : "", spendCurrency: preset?.activityUnit?.toUpperCase() ?? "USD",
    scopeCategory: preset?.scopeCategory ?? "cat1_purchased_goods", replacesEntryId: preset?.id ?? "", message: "", dueDate: "",
  });
  const [f, setF] = useState(blank);
  const set = (k: keyof ReturnType<typeof blank>, v: string) => setF((x) => ({ ...x, [k]: v }));

  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/supplier-requests`, f)).json(),
    onSuccess: async (row: Row & { emailed: boolean }) => {
      onDone(); onOpenChange(false); setF(blank());
      let copied = false;
      if (!row.emailed) { try { await navigator.clipboard.writeText(row.link); copied = true; } catch { /* shown below */ } }
      toast({ title: row.emailed ? `Request emailed to ${row.supplierName}` : "Request created", description: row.emailed ? undefined : copied ? "Link copied. Send it to your supplier." : row.link });
    },
    onError: (e: Error) => toast({ title: "Could not create request", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Request emissions data</DialogTitle>
          <DialogDescription>The supplier gets a link to a short form. Add an email to send it now, or copy the link yourself.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>Supplier *</Label><Input value={f.supplierName} onChange={(e) => set("supplierName", e.target.value)} data-testid="input-supplier-name" /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Supplier contact email</Label><Input type="email" value={f.supplierEmail} onChange={(e) => set("supplierEmail", e.target.value)} placeholder="Optional" /></div>
          <div className="space-y-1"><Label>Your annual spend</Label><Input type="number" min="0" value={f.spend} onChange={(e) => set("spend", e.target.value)} /><p className="text-xs text-muted-foreground">Used to allocate their emissions to you.</p></div>
          <div className="space-y-1"><Label>Currency</Label><Input value={f.spendCurrency} maxLength={3} onChange={(e) => set("spendCurrency", e.target.value.toUpperCase())} /></div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Category</Label>
            <Select value={f.scopeCategory} onValueChange={(v) => set("scopeCategory", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CATEGORIES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Replaces this estimate</Label>
            <Select value={f.replacesEntryId || "none"} onValueChange={(v) => {
              const e = spendEntries.find((x) => x.id === v);
              setF((x) => ({ ...x, replacesEntryId: v === "none" ? "" : v, ...(e ? { spend: String(e.activityData ?? x.spend), spendCurrency: e.activityUnit?.toUpperCase() ?? x.spendCurrency, scopeCategory: e.scopeCategory ?? x.scopeCategory } : {}) }));
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Nothing (add as a new entry)</SelectItem>
                {spendEntries.map((e) => <SelectItem key={e.id} value={e.id}>{e.description} ({t(e.totalCo2e ?? 0)} t)</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>Due date</Label><Input type="date" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Message</Label><Textarea rows={2} value={f.message} onChange={(e) => set("message", e.target.value)} placeholder="Optional note to the supplier" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!f.supplierName.trim() || create.isPending} onClick={() => create.mutate()} data-testid="button-create-supplier-request">
            {create.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} {f.supplierEmail ? "Send request" : "Create link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
