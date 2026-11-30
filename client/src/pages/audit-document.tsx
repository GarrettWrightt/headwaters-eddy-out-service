import { useQuery } from "@tanstack/react-query";
import { BoundaryReport } from "@/components/boundary-report";
import { useParams, Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ArrowLeft, Printer, Download, ShieldCheck, FileSearch, History, Database, AlertCircle } from "lucide-react";
import { useMemo } from "react";
import { scopeCategories } from "@shared/schema";
import type { Client, Project, EmissionEntry, EmissionFactor, AuditLog } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { historicalReportFactor, resolveAppliedFactor } from "@shared/applied-factor";
import { HistoricalCalculations } from "@/components/historical-calculations";

const VERIFICATION_LABELS: Record<string, string> = {
  unverified: "Unverified",
  internal_review: "Internal Review",
  third_party_verified: "Third-Party Verified",
  assured: "Assured (ISO 14064-3)",
};

const VERIFICATION_COLORS: Record<string, string> = {
  unverified: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
  internal_review: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  third_party_verified: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  assured: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
};

const DATA_QUALITY_LABELS: Record<string, string> = {
  measured: "Measured",
  calculated: "Calculated",
  estimated: "Estimated",
  supplier_data: "Supplier Data",
};

function fmtNum(n: number, dp = 2) {
  return n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function fmtDate(ts: string | Date | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function actionLabel(action: string) {
  if (action.includes("create")) return "Created";
  if (action.includes("update") || action.includes("edit")) return "Modified";
  if (action.includes("delete")) return "Deleted";
  if (action.includes("import")) return "Bulk Import";
  return action.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
}

export default function AuditDocument() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();

  const { data: project, isLoading: loadingProject } = useQuery<Project>({
    queryKey: ["/api/projects", id],
  });
  const { data: clients } = useQuery<Client[]>({ queryKey: ["/api/clients"] });
  const { data: entries } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/projects", id, "entries"],
  });
  const { data: verification } = useQuery<ProjectVerificationReport>({
    queryKey: ["/api/projects", id, "verification"],
  });
  const { data: factors } = useQuery<EmissionFactor[]>({
    queryKey: ["/api/emission-factors"],
  });
  const { data: logs } = useQuery<AuditLog[]>({
    queryKey: ["/api/projects", id, "audit-logs"],
  });

  const client = clients?.find(c => c.id === project?.clientId);

  const scope1Entries = entries?.filter(e => e.scope === 1) || [];
  const scope2Entries = entries?.filter(e => e.scope === 2) || [];
  const scope3Entries = entries?.filter(e => e.scope === 3) || [];
  const scope1Total = scope1Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope2Total = scope2Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope3Total = scope3Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const grandTotal = scope1Total + scope2Total + scope3Total;

  const verificationCounts = useMemo(() => {
    const counts: Record<string, number> = { unverified: 0, internal_review: 0, third_party_verified: 0, assured: 0 };
    entries?.forEach(e => {
      const s = e.verificationStatus || "unverified";
      counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [entries]);

  const qualityCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    entries?.forEach(e => {
      const q = e.dataQuality || "measured";
      counts[q] = (counts[q] || 0) + 1;
    });
    return counts;
  }, [entries]);

  const usedFactors = useMemo(() => {
    const factorMap = new Map<string, EmissionFactor>();
    entries?.filter(e => {
      const applied = resolveAppliedFactor(e, factors?.find(f => f.id === e.emissionFactorId));
      return applied.kind !== "direct" && applied.value != null;
    }).map(e => historicalReportFactor(e, factors?.find(f => f.id === e.emissionFactorId))).forEach(f => {
      const key = `${f.id}_${f.scope}_${f.category}`;
      if (!factorMap.has(key)) factorMap.set(key, f);
    });
    return Array.from(factorMap.values());
  }, [entries, factors]);

  const scopeGaps = useMemo(() => {
    const present = new Set(entries?.map(e => e.scope));
    const gaps: string[] = [];
    if (!present.has(1)) gaps.push("Scope 1 — no direct emissions recorded");
    if (!present.has(2)) gaps.push("Scope 2 — no purchased energy emissions recorded");
    if (!present.has(3)) gaps.push("Scope 3 — no value chain emissions recorded");
    return gaps;
  }, [entries]);

  const downloadCsv = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/audit-report`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.name || "audit"}_audit_trail.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Audit trail CSV downloaded" });
    } catch {
      toast({ title: "Download failed", variant: "destructive" });
    }
  };

  const reportDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const refNo = `AUD-${new Date().getFullYear()}-${id?.slice(0, 8).toUpperCase()}`;

  if (loadingProject) {
    return (
      <div className="p-4 md:p-8 space-y-6 max-w-5xl mx-auto">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-8 max-w-5xl mx-auto">
        <p className="text-muted-foreground">Project not found.</p>
        <Link href="/projects"><Button variant="outline" className="mt-4">Back to Projects</Button></Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-8">

      {/* Toolbar */}
      <div className="flex items-center justify-between flex-wrap gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <Link href={`/projects/${id}`}>
            <Button variant="ghost" size="icon" data-testid="button-back-audit-doc">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold">Audit Trail Document</h1>
            <p className="text-sm text-muted-foreground">{project.name} · {client?.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => window.print()} data-testid="button-print-audit">
            <Printer className="h-4 w-4 mr-1" /> Print
          </Button>
          <Button variant="outline" onClick={downloadCsv} data-testid="button-export-audit-csv">
            <Download className="h-4 w-4 mr-1" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Cover */}
      {project && <BoundaryReport boundary={project.inventoryBoundary} />}
      <Card>
        <CardContent className="p-10 space-y-6">
          <div className="text-center space-y-3 pb-8 border-b">
            <p className="text-xs tracking-widest uppercase text-muted-foreground font-semibold">{client?.name}</p>
            <h2 className="text-3xl font-bold tracking-tight" data-testid="text-audit-doc-title">
              GHG Emissions Inventory<br />Audit Trail Document
            </h2>
            <p className="text-muted-foreground">
              {project.reportingPeriodStart} to {project.reportingPeriodEnd}
            </p>
            <p className="text-sm text-muted-foreground">{project.name}</p>
            <div className="flex items-center justify-center gap-6 mt-4 text-xs text-muted-foreground">
              <span>Report Reference: <span className="font-mono font-semibold">{refNo}</span></span>
              <span>Generated: {reportDate}</span>
              <span>Standard: {project.methodology || "GHG Protocol Corporate Standard"}</span>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-primary" />
              Purpose of this Document
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              This Audit Trail Document provides a complete chain-of-custody record for the GHG emissions inventory of{" "}
              <strong className="text-foreground">{client?.name}</strong> for the reporting period ending{" "}
              <strong className="text-foreground">{project.reportingPeriodEnd}</strong>. It is prepared to meet the
              audit trail requirements of the GHG Protocol Corporate Standard, which requires that reports be based
              on a clear audit trail and disclose relevant assumptions and methodology references.
            </p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              This document enables an independent verifier to trace any reported emissions figure back to its
              primary source data, confirm the emission factors applied, review all data changes made during the
              reporting period, and assess the completeness and quality of the underlying evidence. It is intended
              to support third-party assurance in accordance with ISO 14064-3.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Scope of Audit Coverage
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-3">
              {[
                { label: "Total Emission Entries", value: entries?.length || 0 },
                { label: "Audit Log Entries", value: logs?.length || 0 },
                { label: "Emission Factors Used", value: usedFactors.length },
                { label: "Scope Categories Covered", value: new Set(entries?.map(e => e.scope)).size },
              ].map(s => (
                <div key={s.label} className="text-center p-4 rounded-lg border bg-muted/20">
                  <div className="text-2xl font-bold text-primary font-mono">{s.value}</div>
                  <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 1: Inventory Summary */}
      <Card>
        <CardContent className="p-8 space-y-6">
          <h3 className="text-lg font-semibold border-b pb-3">Section 1: Inventory Summary</h3>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[40%]">Emissions Scope</TableHead>
                <TableHead className="text-right">Entries</TableHead>
                <TableHead className="text-right">tCO₂e</TableHead>
                <TableHead className="text-right">% of Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow data-testid="row-audit-scope1">
                <TableCell className="font-medium">Scope 1 — Direct Emissions</TableCell>
                <TableCell className="text-right">{scope1Entries.length}</TableCell>
                <TableCell className="text-right font-mono">{fmtNum(scope1Total / 1000)}</TableCell>
                <TableCell className="text-right">{grandTotal > 0 ? ((scope1Total / grandTotal) * 100).toFixed(1) : "0.0"}%</TableCell>
              </TableRow>
              <TableRow data-testid="row-audit-scope2">
                <TableCell className="font-medium">Scope 2 — Purchased Energy</TableCell>
                <TableCell className="text-right">{scope2Entries.length}</TableCell>
                <TableCell className="text-right font-mono">{fmtNum(scope2Total / 1000)}</TableCell>
                <TableCell className="text-right">{grandTotal > 0 ? ((scope2Total / grandTotal) * 100).toFixed(1) : "0.0"}%</TableCell>
              </TableRow>
              <TableRow data-testid="row-audit-scope3">
                <TableCell className="font-medium">Scope 3 — Value Chain</TableCell>
                <TableCell className="text-right">{scope3Entries.length}</TableCell>
                <TableCell className="text-right font-mono">{fmtNum(scope3Total / 1000)}</TableCell>
                <TableCell className="text-right">{grandTotal > 0 ? ((scope3Total / grandTotal) * 100).toFixed(1) : "0.0"}%</TableCell>
              </TableRow>
              <TableRow className="font-bold bg-muted/30">
                <TableCell>Grand Total</TableCell>
                <TableCell className="text-right">{entries?.length || 0}</TableCell>
                <TableCell className="text-right font-mono">{fmtNum(grandTotal / 1000)}</TableCell>
                <TableCell className="text-right">100.0%</TableCell>
              </TableRow>
            </TableBody>
          </Table>

          <div className="grid grid-cols-2 gap-6">
            <div>
              <h4 className="text-sm font-semibold mb-3">Verification Status</h4>
              <div className="space-y-2">
                {Object.entries(verificationCounts).map(([status, count]) => (
                  <div key={status} className="flex items-center justify-between">
                    <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", VERIFICATION_COLORS[status])}>
                      {VERIFICATION_LABELS[status]}
                    </span>
                    <span className="text-sm font-mono">{count} {count === 1 ? "entry" : "entries"}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-sm font-semibold mb-3">Data Quality Mix</h4>
              <div className="space-y-2">
                {Object.entries(qualityCounts).map(([q, count]) => (
                  <div key={q} className="flex items-center justify-between">
                    <Badge variant="outline" className="text-xs">{DATA_QUALITY_LABELS[q] || q}</Badge>
                    <span className="text-sm font-mono">{count} {count === 1 ? "entry" : "entries"}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {verification && verification.summary.total > 0 && (
            <div className="rounded-md border p-4" data-testid="block-audit-double-check">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <p className="text-sm font-semibold">Automated Data Double-Check</p>
                <span className="ml-auto text-sm font-mono font-bold">
                  {Math.round((verification.summary.verified / verification.summary.total) * 100)}% of entries passed
                </span>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                Independent re-validation of each entry's underlying data (calculation, completeness, evidence,
                provenance, plausibility, factor suitability) — separate from the sign-off status above.
              </p>
              <div className="grid grid-cols-3 gap-3">
                {verification.summary.byScope.map((s) => (
                  <div key={s.scope} className="rounded border bg-muted/20 p-2" data-testid={`audit-double-check-scope-${s.scope}`}>
                    <p className="text-xs font-semibold mb-1">Scope {s.scope}</p>
                    {s.total === 0 ? (
                      <p className="text-xs text-muted-foreground">—</p>
                    ) : (
                      <p className="text-xs font-mono">
                        <span className="text-green-600 dark:text-green-400">{s.verified}✓</span>{" "}
                        {s.review > 0 && <span className="text-amber-600 dark:text-amber-400">{s.review}!</span>}{" "}
                        {s.failed > 0 && <span className="text-red-600 dark:text-red-400">{s.failed}✕</span>}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {scopeGaps.length > 0 && (
            <div className="rounded-md border border-orange-200 bg-orange-50 dark:bg-orange-950/20 dark:border-orange-800 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                <p className="text-sm font-semibold text-orange-800 dark:text-orange-400">Scope Coverage Gaps</p>
              </div>
              {scopeGaps.map(gap => (
                <p key={gap} className="text-xs text-orange-700 dark:text-orange-300">{gap}</p>
              ))}
              <p className="text-xs text-orange-600 dark:text-orange-400 mt-1">
                Verifiers should confirm whether these scopes are intentionally excluded and request written justification.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Data Lineage */}
      <Card>
        <CardContent className="p-8 space-y-4">
          <div className="border-b pb-3">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <Database className="h-5 w-5 text-primary" />
              Section 2: Data Lineage & Source Traceability
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Complete record of every emission entry — activity data, emission factor source, calculated result, and evidence reference.
              An auditor can trace any number in the final report directly to its source using this table.
            </p>
          </div>

          {(!entries || entries.length === 0) ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No emission entries recorded for this project.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead className="w-[5%]">Scope</TableHead>
                    <TableHead className="w-[20%]">Description</TableHead>
                    <TableHead className="w-[12%] text-right">Activity Data</TableHead>
                    <TableHead className="w-[18%]">Emission Factor</TableHead>
                    <TableHead className="w-[5%] text-right">EF Value</TableHead>
                    <TableHead className="w-[8%] text-right">tCO₂e</TableHead>
                    <TableHead className="w-[8%]">Quality</TableHead>
                    <TableHead className="w-[12%]">Evidence Ref.</TableHead>
                    <TableHead className="w-[12%]">Verification</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map(entry => {
                    const ef = historicalReportFactor(entry, factors?.find(f => f.id === entry.emissionFactorId));
                    const efLabel = ef
                      ? `${ef.activityType} (${ef.source}, ${ef.sourceYear || "n/d"})`
                      : entry.customEmissionFactor
                        ? `Custom: ${entry.customFactorSource || "User-defined"}`
                        : "—";
                    const applied = resolveAppliedFactor(entry, factors?.find(f => f.id === entry.emissionFactorId));
                    const efValue = applied.kind === "direct" ? null : applied.value;
                    const allCats = [...scopeCategories[1], ...scopeCategories[2], ...scopeCategories[3]];
                    const cat = allCats.find(c => c.key === entry.scopeCategory);

                    return (
                      <TableRow key={entry.id} data-testid={`row-lineage-${entry.id}`} className="text-xs align-top">
                        <TableCell className="font-mono pt-3">
                          <Badge variant="outline" className="text-xs">
                            S{entry.scope}
                          </Badge>
                          <div className="text-muted-foreground mt-1">{cat?.label?.split(" — ")[0] || entry.scopeCategory}</div>
                        </TableCell>
                        <TableCell className="pt-3 font-medium">{entry.description}</TableCell>
                        <TableCell className="text-right pt-3 font-mono">
                          {fmtNum(entry.activityData, 0)}<br />
                          <span className="text-muted-foreground">{entry.activityUnit}</span>
                        </TableCell>
                        <TableCell className="pt-3 text-muted-foreground leading-relaxed">{efLabel}</TableCell>
                        <TableCell className="text-right pt-3 font-mono">
                          {efValue != null ? fmtNum(efValue, 5) : "—"}
                        </TableCell>
                        <TableCell className="text-right pt-3 font-mono font-semibold">
                          {fmtNum((entry.totalCo2e || 0) / 1000)}
                        </TableCell>
                        <TableCell className="pt-3">
                          <Badge variant="outline" className="text-xs">{DATA_QUALITY_LABELS[entry.dataQuality || "measured"] || entry.dataQuality}</Badge>
                        </TableCell>
                        <TableCell className="pt-3 text-muted-foreground leading-relaxed">
                          {entry.evidenceReference || <span className="italic text-orange-500">No reference</span>}
                        </TableCell>
                        <TableCell className="pt-3">
                          <span className={cn("text-xs px-1.5 py-0.5 rounded font-medium", VERIFICATION_COLORS[entry.verificationStatus || "unverified"])}>
                            {VERIFICATION_LABELS[entry.verificationStatus || "unverified"]}
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 3: Change History */}
      <Card>
        <CardContent className="p-8 space-y-4">
          <div className="border-b pb-3">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              Section 3: Change History Log
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Chronological record of every data change, including who made the change, when, and what the previous and new values were.
              This provides a tamper-evident chain of custody for all inventory data.
            </p>
          </div>

          {(!logs || logs.length === 0) ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No change history recorded for this project.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity Type</TableHead>
                    <TableHead>Previous Value</TableHead>
                    <TableHead>New Value</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...(logs || [])].sort((a, b) => new Date(b.timestamp!).getTime() - new Date(a.timestamp!).getTime()).map((log, idx) => {
                    const prev = log.previousValue as Record<string, any> | null;
                    const next = log.newValue as Record<string, any> | null;

                    const renderValue = (val: Record<string, any> | null) => {
                      if (!val || Object.keys(val).length === 0) return <span className="text-muted-foreground italic">—</span>;
                      return (
                        <div className="space-y-0.5 max-w-[200px]">
                          {Object.entries(val).slice(0, 4).map(([k, v]) => (
                            <div key={k} className="text-xs">
                              <span className="text-muted-foreground">{k}:</span>{" "}
                              <span className="font-mono">{String(v).slice(0, 40)}</span>
                            </div>
                          ))}
                          {Object.keys(val).length > 4 && (
                            <div className="text-xs text-muted-foreground">+{Object.keys(val).length - 4} more fields</div>
                          )}
                        </div>
                      );
                    };

                    return (
                      <TableRow key={log.id || idx} className="text-xs align-top" data-testid={`row-changelog-${log.id}`}>
                        <TableCell className="pt-3 font-mono whitespace-nowrap">{fmtDate(log.timestamp)}</TableCell>
                        <TableCell className="pt-3">
                          <Badge
                            className={cn("text-xs",
                              log.action.includes("create") ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300" :
                              log.action.includes("delete") ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300" :
                              "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
                            )}
                          >
                            {actionLabel(log.action)}
                          </Badge>
                        </TableCell>
                        <TableCell className="pt-3 capitalize">{log.entityType?.replace(/_/g, " ")}</TableCell>
                        <TableCell className="pt-3">{renderValue(prev)}</TableCell>
                        <TableCell className="pt-3">{renderValue(next)}</TableCell>
                        <TableCell className="pt-3 text-muted-foreground">{log.notes || "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 4: Emission Factor Traceability */}
      {usedFactors.length > 0 && (
        <Card>
          <CardContent className="p-8 space-y-4">
            <div className="border-b pb-3">
              <h3 className="text-lg font-semibold">Section 4: Emission Factor Traceability</h3>
              <p className="text-xs text-muted-foreground mt-1">
                All emission factors used in this inventory with full source attribution, GWP standard, and methodology reference.
              </p>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <TableHead>Scope</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Activity Type</TableHead>
                  <TableHead className="text-right">Factor Value</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Year</TableHead>
                  <TableHead>GWP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {usedFactors.sort((a, b) => a.scope - b.scope).map((f, i) => (
                  <TableRow key={`${f.id}-${i}`} className="text-xs" data-testid={`row-ef-${f.id}`}>
                    <TableCell>Scope {f.scope}</TableCell>
                    <TableCell>{f.category}</TableCell>
                    <TableCell className="font-medium">{f.activityType}</TableCell>
                    <TableCell className="text-right font-mono">{fmtNum(f.co2eFactor, 5)}</TableCell>
                    <TableCell className="text-muted-foreground">{f.unit}</TableCell>
                    <TableCell>{f.source}</TableCell>
                    <TableCell>{f.sourceYear || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">{f.gwpSource || "AR5"}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <HistoricalCalculations entries={entries || []} factors={factors} />

      {/* Section 5: Auditor Sign-off */}
      <Card>
        <CardContent className="p-8 space-y-6">
          <h3 className="text-lg font-semibold border-b pb-3">Section 5: Auditor Sign-off & Attestation</h3>

          <p className="text-sm text-muted-foreground leading-relaxed">
            The following section is intended for completion by the verifying party in accordance with
            ISO 14064-3 or the applicable assurance standard. This document should be provided to the
            auditor alongside all supporting evidence referenced in Section 2.
          </p>

          <div className="grid md:grid-cols-2 gap-8">
            {[
              { label: "Prepared by", hint: "Name, title, and organisation" },
              { label: "Reviewed by", hint: "Internal sign-off" },
              { label: "Third-Party Verifier", hint: "Verification body and accreditation" },
              { label: "Verification Date", hint: "Date of verification completion" },
            ].map(field => (
              <div key={field.label} className="space-y-1">
                <p className="text-sm font-semibold">{field.label}</p>
                <div className="h-10 border-b-2 border-dashed border-muted-foreground/30" />
                <p className="text-xs text-muted-foreground">{field.hint}</p>
              </div>
            ))}
          </div>

          <div className="rounded-md border p-4 bg-muted/20 text-xs text-muted-foreground leading-relaxed">
            <strong className="text-foreground">Attestation statement:</strong>{" "}
            This audit trail document accurately represents all GHG emissions data, methodologies, emission factors, and
            change records for {client?.name || "the organization"} for the reporting period{" "}
            {project.reportingPeriodStart} to {project.reportingPeriodEnd}. All data has been captured using the
            Headwaters Carbon Accounting platform in accordance with the {project.methodology || "GHG Protocol Corporate Standard"}.
            Reference: <span className="font-mono">{refNo}</span>. Generated: {reportDate}.
          </div>
        </CardContent>
      </Card>

    </div>
  );
}
