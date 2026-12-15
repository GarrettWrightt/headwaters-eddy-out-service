import { useRef, useState } from "react";
import { Upload, Loader2, FileText, Check, AlertTriangle, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { activityUnitsCompatible } from "@shared/activity-units";
import { scopeCategories, type EmissionFactor } from "@shared/schema";

interface ExtractedEntry {
  description: string;
  scope: 1 | 2 | 3;
  scopeCategory: string;
  activityData: number;
  activityUnit: string;
  totalCo2e?: number;
  customEmissionFactor?: number;
  customFactorUnit?: string;
  customFactorSource?: string;
  dataQuality: "measured" | "calculated" | "estimated";
  evidenceReference?: string;
  notes?: string;
  confidence: "high" | "medium" | "low";
  extractedFrom: string;
}

const scopeName: Record<number, string> = { 1: "Scope 1 · direct", 2: "Scope 2 · energy", 3: "Scope 3 · value chain" };
const catLabels: Record<string, string> = {};
for (const s of [1, 2, 3] as const) for (const c of scopeCategories[s]) catLabels[c.key] = c.label;

function badge(c: "high" | "medium" | "low") {
  if (c === "high") return <Badge className="bg-green-600 px-1.5 py-0 text-[10px]">High confidence</Badge>;
  if (c === "medium") return <Badge variant="outline" className="border-yellow-500 px-1.5 py-0 text-[10px] text-yellow-600">Check this</Badge>;
  return <Badge variant="outline" className="border-red-400 px-1.5 py-0 text-[10px] text-red-500">Low — review</Badge>;
}

/**
 * Drop one document (a utility bill, fuel receipt, expense report) and the
 * extractor splits it into the right scopes — gas into Scope 1, electricity
 * into Scope 2, travel into Scope 3 — then adds every line across the
 * inventory in a single confirm. It reuses the same engine and bulk-create
 * path as the full importer, so the walkthrough stays the one place to work.
 */
export function DocDropzone({ projectId, projectCountry, onSaved }: {
  projectId: string;
  projectCountry?: string;
  onSaved?: (count: number) => void;
}) {
  const { toast } = useToast();
  // US-first: assume the United States when a project has no country set, so a
  // scanned bill matches US grid and fuel factors by default.
  const country = projectCountry && projectCountry.trim() ? projectCountry : "US";
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"idle" | "reading" | "confirm">("idle");
  const [entries, setEntries] = useState<ExtractedEntry[]>([]);
  const [fileName, setFileName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => { setStep("idle"); setEntries([]); setFileName(""); setError(null); if (fileRef.current) fileRef.current.value = ""; };

  const read = async (file: File) => {
    setFileName(file.name);
    setError(null);
    setStep("reading");
    try {
      const fd = new FormData();
      fd.append("pdf", file);
      const res = await fetch("/api/import/pdf", { method: "POST", body: fd, credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message || data?.error || "That document couldn't be read. Try a utility bill, fuel receipt, or expense report as a PDF.");
        setStep("idle");
        return;
      }
      const found: ExtractedEntry[] = Array.isArray(data?.entries) ? data.entries : [];
      if (!found.length) {
        setError("No emissions data was found in that file. A utility bill, fuel receipt, or expense report works best.");
        setStep("idle");
        return;
      }
      setEntries(found);
      setStep("confirm");
      trackEvent("pdf_extracted", { project_id: projectId, source: "walkthrough", count: found.length });
    } catch {
      setError("Upload failed. Check your connection and try again.");
      setStep("idle");
    }
  };

  // Prefer a factor the document itself gives; fall back to a location-matched
  // published factor so every added line computes real emissions.
  const resolveFactor = async (e: ExtractedEntry): Promise<Record<string, unknown> | null> => {
    if (e.customEmissionFactor != null) {
      return { customEmissionFactor: e.customEmissionFactor, customFactorSource: e.customFactorSource || `Extracted from ${fileName}` };
    }
    if (e.totalCo2e != null) return { totalCo2e: e.totalCo2e };
    if (country) {
      try {
        const q = new URLSearchParams({ category: e.scopeCategory, country, unit: e.activityUnit, projectId }).toString();
        const r = await fetch(`/api/emission-factors/best-match?${q}`);
        if (r.ok) {
          const m = await r.json();
          if (m?.factor && activityUnitsCompatible(e.activityUnit, (m.factor as EmissionFactor).unit)) {
            return { emissionFactorId: (m.factor as EmissionFactor).id };
          }
        }
      } catch { /* fall through */ }
    }
    return null;
  };

  const addAll = async () => {
    setSaving(true);
    try {
      const payloads: Record<string, unknown>[] = [];
      const skipped: ExtractedEntry[] = [];
      for (const e of entries) {
        const factor = await resolveFactor(e);
        if (!factor) { skipped.push(e); continue; }
        payloads.push({
          projectId, scope: e.scope, scopeCategory: e.scopeCategory, description: e.description,
          activityData: e.activityData, activityUnit: e.activityUnit, dataQuality: e.dataQuality,
          evidenceReference: e.evidenceReference,
          notes: e.notes ? `${e.notes} [From ${fileName}]` : `From ${fileName}`,
          ...factor,
        });
      }
      if (payloads.length) {
        await apiRequest("POST", "/api/emission-entries/bulk", { entries: payloads });
        for (const key of [["/api/emission-entries"], ["/api/projects", projectId, "entries"], ["/api/projects", projectId, "verification"], ["/api/projects", projectId, "data-quality"], [`/api/projects/${projectId}/reduction-plan`]]) {
          queryClient.invalidateQueries({ queryKey: key });
        }
        trackEvent("emission_entry_created", { project_id: projectId, source: "walkthrough_upload", count: payloads.length });
        onSaved?.(payloads.length);
      }
      if (skipped.length && payloads.length) {
        toast({ title: `Added ${payloads.length}, ${skipped.length} need a factor`, description: "Open the full importer to pick a factor for the rest." });
      } else if (skipped.length) {
        toast({ title: "Couldn't add these automatically", description: "Open the full importer to choose a factor for each line.", variant: "destructive" });
      } else {
        toast({ title: `Added ${payloads.length} ${payloads.length === 1 ? "entry" : "entries"}`, description: "Sorted into the right scopes. Totals updated." });
      }
      reset();
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Summary of which scopes this document touches, for the "populates across
  // the whole inventory" reassurance.
  const scopeCounts = entries.reduce<Record<number, number>>((m, e) => { m[e.scope] = (m[e.scope] ?? 0) + 1; return m; }, {});
  const scopesTouched = Object.keys(scopeCounts).map(Number).sort();

  return (
    <div className="rounded-lg border bg-primary/5 p-3" data-testid="doc-dropzone">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        data-testid="input-doc-upload"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }}
      />

      {step === "idle" && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-medium">Upload a bill or document</p>
              <p className="text-xs text-muted-foreground">We read it and sort each item into the right scope for you. One gas-and-electric bill fills both Scope 1 and Scope 2.</p>
              {error && <p className="mt-1 text-xs text-red-500" role="alert" data-testid="doc-upload-error">{error}</p>}
            </div>
          </div>
          <Button size="sm" className="shrink-0 gap-1" onClick={() => fileRef.current?.click()} data-testid="button-doc-upload">
            <Upload className="h-4 w-4" /> Choose a PDF
          </Button>
        </div>
      )}

      {step === "reading" && (
        <div className="flex items-center gap-2 py-1 text-sm" data-testid="doc-reading">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Reading <span className="font-medium">{fileName}</span> and sorting it into scopes…</span>
        </div>
      )}

      {step === "confirm" && (
        <div className="space-y-3" data-testid="doc-confirm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm">
              <FileText className="h-4 w-4 text-primary" />
              <span>Found <span className="font-semibold" data-testid="doc-found-count">{entries.length}</span> {entries.length === 1 ? "item" : "items"} in <span className="font-medium">{fileName}</span></span>
            </div>
            <button type="button" onClick={reset} className="text-muted-foreground hover:text-foreground" aria-label="Cancel" data-testid="button-doc-cancel"><X className="h-4 w-4" /></button>
          </div>

          {scopesTouched.length > 1 && (
            <p className="rounded-md bg-primary/10 px-2.5 py-1.5 text-xs" data-testid="doc-scope-summary">
              This document fills {scopesTouched.map((s) => `Scope ${s} (${scopeCounts[s]})`).join(" and ")}. We'll add them all at once.
            </p>
          )}

          <div className="space-y-1.5" data-testid="doc-entry-list">
            {entries.map((e, i) => (
              <div key={i} className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 text-sm" data-testid={`doc-entry-${i}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium">{e.description}</span>
                    {badge(e.confidence)}
                  </div>
                  <p className="text-xs text-muted-foreground">{scopeName[e.scope]} · {catLabels[e.scopeCategory] ?? e.scopeCategory}</p>
                </div>
                <span className="shrink-0 tabular-nums text-muted-foreground">{e.activityData.toLocaleString()} {e.activityUnit}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" className="gap-1" onClick={addAll} disabled={saving} data-testid="button-doc-add-all">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {saving ? "Adding…" : `Add all ${entries.length} to my inventory`}
            </Button>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5" /> Review the low-confidence lines before you sign off.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
