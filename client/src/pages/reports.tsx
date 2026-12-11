import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Download, FileText, BarChart3, TrendingUp, Flame, Zap, Globe, ArrowRight } from "lucide-react";
import { Link, useSearch } from "wouter";
import { useEffect, useState } from "react";
import { InventoryWorkspace, ProjectAccessNotice } from "@/components/inventory-workspace";
import { NextStepBanner } from "@/components/next-step-banner";
import { projectSelectionState } from "@/lib/inventory-workflow";
import { useToast } from "@/hooks/use-toast";
import { formatEmissionsSet, formatEmissionsShort } from "@/lib/utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import type { Project, Client, EmissionEntry } from "@shared/schema";

export default function Reports() {
  const search = useSearch();
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => new URLSearchParams(search).get("project") || "all");
  useEffect(() => { setSelectedProjectId(new URLSearchParams(search).get("project") || "all"); }, [search]);
  const { toast } = useToast();

  const { data: projects, isLoading: loadingProjects, isError: projectsFailed, refetch: retryProjects } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });

  const { data: clients } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const { data: entries, isLoading: loadingEntries, isError: entriesFailed, refetch: retryEntries } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/emission-entries"],
  });

  // A business org usually has a single project; preselect it so the submit
  // actions show straight away instead of the "pick a project" hint.
  useEffect(() => {
    if (projects && projects.length === 1 && !new URLSearchParams(search).get("project")) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredEntries = selectedProjectId === "all"
    ? entries || []
    : entries?.filter((e) => e.projectId === selectedProjectId) || [];

  const scope1Total = filteredEntries.filter((e) => e.scope === 1).reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope2Total = filteredEntries.filter((e) => e.scope === 2).reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope3Total = filteredEntries.filter((e) => e.scope === 3).reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const totalCost = filteredEntries.reduce((s, e) => s + (e.cost || 0), 0);

  const categoryBreakdown: Record<string, number> = {};
  filteredEntries.forEach((e) => {
    const key = e.scopeCategory;
    categoryBreakdown[key] = (categoryBreakdown[key] || 0) + (e.totalCo2e || 0);
  });

  const chartData = Object.entries(categoryBreakdown).map(([cat, val]) => ({
    category: cat.length > 25 ? cat.slice(0, 25) + "..." : cat,
    emissions: Number(val.toFixed(2)),
  })).sort((a, b) => b.emissions - a.emissions);

  const downloadReport = async (projectId: string, type: "report" | "audit-report") => {
    try {
      const url = projectId === "all"
        ? `/api/${type === "report" ? "export-all" : "audit-logs/export"}`
        : `/api/projects/${projectId}/${type}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Report download failed");
      const blob = await res.blob();
      // The change log only has rows once edits are made inside Headwaters. A
      // freshly imported or seeded inventory produces a header-only file, which
      // reads as broken, so explain it instead of a silent "success".
      if (type === "audit-report") {
        const text = await blob.text();
        const rows = text.trim().split("\n").filter(Boolean);
        if (rows.length <= 1) {
          toast({
            title: "No change log entries yet",
            description: "The change log records edits made inside Headwaters. There are none to export yet. Open a project's Audit trail document for the full entry-by-entry record.",
          });
          return;
        }
      }
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `${type === "report" ? "data-export" : "change-log"}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      toast({ title: "Downloaded successfully" });
    } catch {
      toast({ title: "Download failed", variant: "destructive" });
    }
  };

  const downloadDocx = async (projectId: string) => {
    try {
      toast({ title: "Generating report…", description: "This may take a few seconds." });
      const res = await fetch(`/api/projects/${projectId}/report/docx`);
      if (!res.ok) throw new Error("failed");
      const blob = await res.blob();
      const proj = projects?.find((p) => p.id === projectId);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `${proj?.name || "report"}_GHG_Report.docx`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      toast({ title: "Report downloaded", description: "Open in Microsoft Word or Google Docs." });
    } catch {
      toast({ title: "Error generating report", variant: "destructive" });
    }
  };

  const isLoading = loadingProjects || loadingEntries;

  // Share one unit across the three scope cards so they stay comparable.
  const [scope1Fmt, scope2Fmt, scope3Fmt] = formatEmissionsSet([scope1Total, scope2Total, scope3Total]);
  const selectionState = projectSelectionState(selectedProjectId, projects, projectsFailed ? "error" : loadingProjects ? "loading" : "success", true);
  if (projectsFailed || ["loading", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={projectsFailed ? "error" : selectionState as "loading" | "unavailable"} retry={() => void retryProjects()} /></div>;
  if (entriesFailed) return <div className="space-y-3 p-4 md:p-8"><p role="alert">Report data could not be loaded. No zero total is inferred.</p><Button onClick={() => void retryEntries()}>Retry report data</Button></div>;
  const selectedProject = projects?.find(p => p.id === selectedProjectId);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight" data-testid="text-reports-title">Reports</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Totals and data exports across your projects. The formal GHG report (.docx) and framework PDFs live on each project's page.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
            <SelectTrigger className="w-56" data-testid="select-report-project">
              <SelectValue placeholder="All Projects" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Projects</SelectItem>
              {projects?.map((p) => {
                const client = clients?.find((c) => c.id === p.clientId);
                return (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({client?.name})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
      </div>

      {selectedProject && !selectedProject.lockedAt && <NextStepBanner project={selectedProject} />}
      {selectedProject && <InventoryWorkspace key={selectedProject.id} project={selectedProject} reportPreparation />}
      {!isLoading && (!projects?.length || !filteredEntries.length) && (
        <Card data-testid="card-reports-empty">
          <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center mb-4">
              <BarChart3 className="h-7 w-7 opacity-40" />
            </div>
            <h3 className="text-lg font-medium mb-1 text-foreground">
              {!projects?.length ? "No projects yet" : "No emission data yet"}
            </h3>
            <p className="text-sm text-center max-w-sm mb-5">
              {!projects?.length
                ? "Create a client and project first, then add emission entries to generate GHG reports."
                : "Add emission entries to a project to see your GHG inventory reports and charts."}
            </p>
            <div className="flex gap-2 flex-wrap justify-center">
              {!projects?.length ? (
                <Link href="/clients">
                  <Button data-testid="button-reports-empty-clients">
                    Start with Clients <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </Link>
              ) : (
                <Link href="/projects">
                  <Button data-testid="button-reports-empty-projects">
                    Go to Projects <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-chart-1/12 p-2">
                <Flame className="h-4 w-4 text-chart-1" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Scope 1 - Direct</p>
            </div>
            {isLoading ? <Skeleton className="h-7 w-24 mt-3" /> : (
              <div className="mt-3" data-testid="text-report-scope1">
                <p className="text-2xl font-bold">{scope1Fmt.value}</p>
                <p className="text-xs text-muted-foreground">{scope1Fmt.unit}</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-chart-2/12 p-2">
                <Zap className="h-4 w-4 text-chart-2" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Scope 2 - Energy</p>
            </div>
            {isLoading ? <Skeleton className="h-7 w-24 mt-3" /> : (
              <div className="mt-3" data-testid="text-report-scope2">
                <p className="text-2xl font-bold">{scope2Fmt.value}</p>
                <p className="text-xs text-muted-foreground">{scope2Fmt.unit}</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-chart-3/12 p-2">
                <Globe className="h-4 w-4 text-chart-3" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Scope 3 - Indirect</p>
            </div>
            {isLoading ? <Skeleton className="h-7 w-24 mt-3" /> : (
              <div className="mt-3" data-testid="text-report-scope3">
                <p className="text-2xl font-bold">{scope3Fmt.value}</p>
                <p className="text-xs text-muted-foreground">{scope3Fmt.unit}</p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-violet-500/10 p-2">
                <BarChart3 className="h-4 w-4 text-violet-500" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Total Cost</p>
            </div>
            {isLoading ? <Skeleton className="h-7 w-24 mt-3" /> : (
              <div className="mt-3" data-testid="text-report-cost">
                <p className="text-2xl font-bold">
                  ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <BarChart3 className="h-4 w-4" /> Emissions by Category
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : chartData.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
              <BarChart3 className="h-8 w-8 mb-2" />
              <p className="text-sm">No data to display</p>
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 20, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                  <XAxis type="number" fontSize={11} stroke="hsl(var(--muted-foreground))" tickFormatter={(v) => (v === 0 ? "0" : formatEmissionsShort(v))} />
                  <YAxis type="category" dataKey="category" width={160} fontSize={10} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    formatter={(value: number) => [formatEmissionsShort(value), "Emissions"]}
                    contentStyle={{
                      background: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "6px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="emissions" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <TrendingUp className="h-4 w-4" /> Year-over-Year Comparison
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (() => {
            const projectsForComparison = selectedProjectId === "all" 
              ? (projects || [])
              : (projects || []).filter(p => p.id === selectedProjectId);

            const periodData = projectsForComparison.map(p => {
              const pEntries = (entries || []).filter(e => e.projectId === p.id);
              const startYear = p.reportingPeriodStart?.slice(0, 4) || "N/A";
              const s1 = pEntries.filter(e => e.scope === 1).reduce((s, e) => s + (e.totalCo2e || 0), 0);
              const s2 = pEntries.filter(e => e.scope === 2).reduce((s, e) => s + (e.totalCo2e || 0), 0);
              const s3 = pEntries.filter(e => e.scope === 3).reduce((s, e) => s + (e.totalCo2e || 0), 0);
              return {
                project: p.name.length > 25 ? p.name.slice(0, 25) + "..." : p.name,
                period: `${p.reportingPeriodStart} to ${p.reportingPeriodEnd}`,
                year: startYear,
                scope1: s1,
                scope2: s2,
                scope3: s3,
                total: s1 + s2 + s3,
                entryCount: pEntries.length,
                client: clients?.find(c => c.id === p.clientId)?.name || "",
              };
            }).filter(d => d.total > 0);

            if (periodData.length === 0) {
              return (
                <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                  <TrendingUp className="h-8 w-8 mb-2" />
                  <p className="text-sm">Add data to multiple projects to compare year-over-year</p>
                </div>
              );
            }

            const yoyChartData = periodData.map(d => ({
              name: d.project,
              "Scope 1": Number(d.scope1.toFixed(2)),
              "Scope 2": Number(d.scope2.toFixed(2)),
              "Scope 3": Number(d.scope3.toFixed(2)),
            }));

            return (
              <div className="space-y-4">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={yoyChartData} margin={{ left: 10, right: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" fontSize={10} stroke="hsl(var(--muted-foreground))" />
                      <YAxis fontSize={11} tickFormatter={(v) => (v === 0 ? "0" : formatEmissionsShort(v))} stroke="hsl(var(--muted-foreground))" />
                      <Tooltip
                        formatter={(value: number) => [formatEmissionsShort(value), ""]}
                        contentStyle={{
                          background: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: "6px",
                          fontSize: "12px",
                        }}
                      />
                      <Legend fontSize={11} />
                      <Bar dataKey="Scope 1" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Scope 2" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Scope 3" fill="hsl(var(--chart-3))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-yoy-comparison">
                    <thead>
                      <tr className="border-b text-left">
                        <th className="pb-2 font-medium">Project</th>
                        <th className="pb-2 font-medium">Period</th>
                        <th className="pb-2 font-medium text-right">Scope 1</th>
                        <th className="pb-2 font-medium text-right">Scope 2</th>
                        <th className="pb-2 font-medium text-right">Scope 3</th>
                        <th className="pb-2 font-medium text-right">Total Emissions</th>
                        <th className="pb-2 font-medium text-center">Entries</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodData.map((row, i) => (
                        <tr key={i} className="border-b last:border-0">
                          <td className="py-2">{row.project}</td>
                          <td className="py-2 text-xs text-muted-foreground">{row.period}</td>
                          <td className="py-2 text-right font-mono text-xs">{formatEmissionsShort(row.scope1)}</td>
                          <td className="py-2 text-right font-mono text-xs">{formatEmissionsShort(row.scope2)}</td>
                          <td className="py-2 text-right font-mono text-xs">{formatEmissionsShort(row.scope3)}</td>
                          <td className="py-2 text-right font-mono text-xs font-medium">{formatEmissionsShort(row.total)}</td>
                          <td className="py-2 text-center">{row.entryCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted-foreground">
                  Year-over-year comparisons are most meaningful when projects use consistent boundaries, methodologies, and emission factors across reporting periods. GHG Protocol requires base year recalculation when structural changes occur.
                </p>
              </div>
            );
          })()}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Download &amp; submit</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Formal reports — the files you hand to a client, auditor, or regulator */}
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Formal reports</p>
            {selectedProjectId === "all" ? (
              <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="formal-reports-hint">
                Pick a single project above to download its GHG report (.docx) and framework PDFs. These are the files you send to a client, auditor, or regulator.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => downloadDocx(selectedProjectId)}
                  className="flex items-start gap-3 rounded-md border p-3 text-left hover-elevate"
                  data-testid="button-reports-docx"
                >
                  <Download className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Download report (.docx)</p>
                    <p className="text-xs text-muted-foreground">The formal GHG report you submit</p>
                  </div>
                </button>
                <Link
                  href={`/projects/${selectedProjectId}/ghg-report`}
                  className="flex items-start gap-3 rounded-md border p-3 text-left hover-elevate"
                  data-testid="link-reports-ghg"
                >
                  <FileText className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Preview GHG report</p>
                    <p className="text-xs text-muted-foreground">Read the full report on screen first</p>
                  </div>
                </Link>
                <Link
                  href={`/projects/${selectedProjectId}/disclosures`}
                  className="flex items-start gap-3 rounded-md border p-3 text-left hover-elevate"
                  data-testid="link-reports-disclosures"
                >
                  <FileText className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Framework disclosures</p>
                    <p className="text-xs text-muted-foreground">CDP, CSRD and VSME ready PDFs</p>
                  </div>
                </Link>
                <Link
                  href={`/projects/${selectedProjectId}/audit-document`}
                  className="flex items-start gap-3 rounded-md border p-3 text-left hover-elevate"
                  data-testid="link-reports-audit-doc"
                >
                  <FileText className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Audit trail document</p>
                    <p className="text-xs text-muted-foreground">Chain of custody for your auditor</p>
                  </div>
                </Link>
              </div>
            )}
          </div>

          {/* Data files — raw spreadsheets for your own records */}
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Data files</p>
            <div className="flex items-center justify-between p-3 rounded-md border">
              <div className="flex items-center gap-3">
                <Download className="h-5 w-5 text-chart-4" />
                <div>
                  <p className="text-sm font-medium">Data export (CSV)</p>
                  <p className="text-xs text-muted-foreground">Every entry with its full calculation trace</p>
                </div>
              </div>
              <Button
                variant="outline"
                disabled={isLoading}
                onClick={() => downloadReport(selectedProjectId, "report")}
                data-testid="button-export-inventory"
              >
                <Download className="h-4 w-4 mr-1" /> Download
              </Button>
            </div>
            <div className="flex items-center justify-between p-3 rounded-md border">
              <div className="flex items-center gap-3">
                <Download className="h-5 w-5 text-chart-4" />
                <div>
                  <p className="text-sm font-medium">Change log (CSV)</p>
                  <p className="text-xs text-muted-foreground">Every edit made inside Headwaters. A newly imported inventory may have none yet.</p>
                </div>
              </div>
              <Button
                variant="outline"
                disabled={isLoading}
                onClick={() => downloadReport(selectedProjectId, "audit-report")}
                data-testid="button-export-audit"
              >
                <Download className="h-4 w-4 mr-1" /> Download
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
