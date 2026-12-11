import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { InventoryStepper } from "@/components/inventory-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ArrowLeft, Download, Printer, FileText, Settings, Save } from "lucide-react";
import { useMemo, useState, useEffect } from "react";
import { BoundaryReport } from "@/components/boundary-report";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { scopeCategories } from "@shared/schema";
import type { Client, Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { historicalReportFactor } from "@shared/applied-factor";
import { HistoricalCalculations } from "@/components/historical-calculations";

export default function GHGReport() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const [reportTitle, setReportTitle] = useState("");
  const [preparerName, setPreparerName] = useState("");
  const [settingsInitialized, setSettingsInitialized] = useState(false);

  const { data: project, isLoading: loadingProject } = useQuery<Project>({
    queryKey: ["/api/projects", id],
  });

  useEffect(() => {
    if (project && !settingsInitialized) {
      setReportTitle(project.reportTitle || "");
      setPreparerName(project.preparerName || "");
      setSettingsInitialized(true);
    }
  }, [project, settingsInitialized]);

  const saveReportSettingsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/projects/${id}/report-settings`, { reportTitle, preparerName });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id] });
      toast({ title: "Report settings saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const { data: clients } = useQuery<Client[]>({ queryKey: ["/api/clients"] });
  const { data: entries } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/projects", id, "entries"],
  });
  const { data: factors } = useQuery<EmissionFactor[]>({
    queryKey: ["/api/emission-factors"],
  });
  const { data: verification } = useQuery<ProjectVerificationReport>({
    queryKey: ["/api/projects", id, "verification"],
  });

  const client = clients?.find((c) => c.id === project?.clientId);

  const scope1Entries = entries?.filter((e) => e.scope === 1) || [];
  const scope2Entries = entries?.filter((e) => e.scope === 2) || [];
  const scope3Entries = entries?.filter((e) => e.scope === 3) || [];

  const scope1Total = scope1Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope2LocationTotal = scope2Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);

  const scope2MarketEntries = scope2Entries.filter((e) => {
    const ef = historicalReportFactor(e, factors?.find((f) => f.id === e.emissionFactorId));
    return ef?.isMarketBased;
  });
  const scope2NonMarketEntries = scope2Entries.filter((e) => {
    const ef = historicalReportFactor(e, factors?.find((f) => f.id === e.emissionFactorId));
    return !ef?.isMarketBased;
  });
  const scope2MarketTotal = scope2MarketEntries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const scope2LocationOnlyTotal = scope2NonMarketEntries.reduce((s, e) => s + (e.totalCo2e || 0), 0);

  const scope3ByCategory = useMemo(() => {
    const catMap: Record<string, { label: string; total: number; entries: EmissionEntry[] }> = {};
    scopeCategories[3].forEach((cat) => {
      catMap[cat.key] = { label: cat.label, total: 0, entries: [] };
    });
    scope3Entries.forEach((e) => {
      if (catMap[e.scopeCategory]) {
        catMap[e.scopeCategory].total += e.totalCo2e || 0;
        catMap[e.scopeCategory].entries.push(e);
      } else {
        if (!catMap["__other"]) catMap["__other"] = { label: "Other Scope 3", total: 0, entries: [] };
        catMap["__other"].total += e.totalCo2e || 0;
        catMap["__other"].entries.push(e);
      }
    });
    return Object.entries(catMap).filter(([, v]) => v.entries.length > 0);
  }, [scope3Entries]);

  const scope3Total = scope3Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
  const grandTotalLocation = scope1Total + scope2LocationTotal + scope3Total;
  const grandTotalMarket = scope1Total + (scope2MarketTotal + scope2LocationOnlyTotal) + scope3Total;

  const usedFactors = (entries || []).map(e => historicalReportFactor(e, factors?.find(f => f.id === e.emissionFactorId)));

  const efSourceSummary = useMemo(() => {
    const sourceMap = new Map<string, { source: string; year: string | null; gwp: string; categories: Set<string> }>();
    usedFactors.forEach((f) => {
      const key = `${f.source}_${f.sourceYear}_${f.gwpSource}`;
      if (!sourceMap.has(key)) {
        sourceMap.set(key, { source: f.source, year: f.sourceYear, gwp: f.gwpSource || "AR5", categories: new Set() });
      }
      sourceMap.get(key)!.categories.add(`Scope ${f.scope}`);
    });
    return Array.from(sourceMap.values()).sort((a, b) => a.source.localeCompare(b.source));
  }, [usedFactors]);

  const dataQualitySummary = useMemo(() => {
    const counts: Record<string, number> = {};
    entries?.forEach((e) => {
      const q = e.dataQuality || "measured";
      counts[q] = (counts[q] || 0) + 1;
    });
    return counts;
  }, [entries]);

  const gwpSources = useMemo(() => {
    const s = new Set<string>();
    usedFactors.forEach((f) => { if (f.gwpSource) s.add(f.gwpSource); });
    return Array.from(s).join(", ") || "AR5";
  }, [usedFactors]);

  const hasScope3 = scope3Entries.length > 0;
  const hasMarketBased = scope2MarketEntries.length > 0;
  const totalEntries = entries?.length || 0;

  const fmt = (val: number, dp = 2) =>
    val.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });

  const fmtT = (kg: number) => fmt(kg / 1000);
  const pct = (part: number, total: number) =>
    total > 0 ? ((part / total) * 100).toFixed(1) + "%" : "—";

  const reportDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const refNo = `GHG-${new Date().getFullYear()}-${id?.slice(0, 8).toUpperCase()}`;

  const downloadCSV = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/report`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.name || "report"}_ghg_report.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Report downloaded" });
    } catch {
      toast({ title: "Error downloading report", variant: "destructive" });
    }
  };

  const downloadDocx = async () => {
    try {
      toast({ title: "Generating report…", description: "This may take a few seconds." });
      const res = await fetch(`/api/projects/${id}/report/docx`);
      if (!res.ok) throw new Error("Failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.name || "report"}_GHG_Report.docx`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Report downloaded", description: "Open in Microsoft Word or Google Docs." });
    } catch {
      toast({ title: "Error generating report", variant: "destructive" });
    }
  };

  if (loadingProject) {
    return (
      <div className="p-4 md:p-8 space-y-6 max-w-5xl mx-auto">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto">
        <p className="text-muted-foreground">Project not found.</p>
        <Link href="/projects"><Button variant="outline" className="mt-4">Back</Button></Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      {project && <InventoryStepper project={project} />}

      {/* Toolbar */}
      <div className="flex items-center justify-between flex-wrap gap-4 mb-6 print:hidden">
        <div className="flex items-center gap-3">
          <Link href={`/projects/${id}`}>
            <Button variant="ghost" size="icon" data-testid="button-back-report">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold">GHG Emissions Report</h1>
            <p className="text-sm text-muted-foreground">{project.name} · {client?.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href={`/projects/${id}/audit-document`}>
            <Button variant="outline" data-testid="button-view-audit-from-report">
              <FileText className="h-4 w-4 mr-1" /> Audit Document
            </Button>
          </Link>
          <Button variant="outline" onClick={() => window.print()} data-testid="button-print-report">
            <Printer className="h-4 w-4 mr-1" /> Print
          </Button>
          <Button variant="outline" onClick={downloadCSV} data-testid="button-download-csv">
            <Download className="h-4 w-4 mr-1" /> Export CSV
          </Button>
          <Button onClick={downloadDocx} data-testid="button-download-docx">
            <Download className="h-4 w-4 mr-1" /> Download Report (.docx)
          </Button>
        </div>
      </div>

      {/* Report Settings */}
      {project && <BoundaryReport boundary={project.inventoryBoundary} />}
      <Card className="mb-6 print:hidden">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-muted-foreground" />
            <CardTitle className="text-sm font-medium">Report Settings</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Customize the title and preparer before downloading the DOCX report. Settings are saved per project.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reportTitle" className="text-xs">Custom Report Title</Label>
              <Input
                id="reportTitle"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder="Greenhouse Gas Emissions Report"
                disabled={!canWrite}
                data-testid="input-report-title"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="preparerName" className="text-xs">Preparer Name</Label>
              <Input
                id="preparerName"
                value={preparerName}
                onChange={(e) => setPreparerName(e.target.value)}
                placeholder="e.g. Jane Smith"
                disabled={!canWrite}
                data-testid="input-preparer-name"
              />
            </div>
          </div>
          {canWrite && (
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              onClick={() => saveReportSettingsMutation.mutate()}
              disabled={saveReportSettingsMutation.isPending}
              data-testid="button-save-report-settings"
            >
              <Save className="h-3.5 w-3.5 mr-1" />
              {saveReportSettingsMutation.isPending ? "Saving…" : "Save Settings"}
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="space-y-8">

        {/* Cover Page */}
        <Card>
          <CardContent className="p-10">
            <div className="text-center space-y-3 pb-8 border-b">
              <div className="inline-block bg-primary/5 border rounded-full px-4 py-1 text-xs text-muted-foreground mb-2">
                Reference: <span className="font-mono font-semibold">{refNo}</span>
              </div>
              <p className="text-sm font-semibold tracking-wider uppercase text-muted-foreground">{client?.name}</p>
              <h2 className="text-3xl font-bold tracking-tight" data-testid="text-report-title">
                Greenhouse Gas Emissions Report
              </h2>
              <p className="text-lg text-muted-foreground">
                Greenhouse Gas Emissions of {client?.name}'s Operations
              </p>
              <p className="text-base text-muted-foreground font-medium">
                for the year ended {project.reportingPeriodEnd}
              </p>
              <div className="flex items-center justify-center gap-6 mt-6 text-xs text-muted-foreground border-t pt-4">
                <span>Project: {project.name}</span>
                {project.baselineYear && <span>Baseline Year: {project.baselineYear}</span>}
                <span>Prepared: {reportDate}</span>
                <span>Standard: {project.methodology || "GHG Protocol Corporate Standard"}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* About this Report */}
        <Card>
          <CardContent className="p-8 space-y-6">
            <h3 className="text-lg font-semibold border-b pb-3">About this Report</h3>

            <div className="space-y-3 text-sm leading-relaxed">
              <p>
                {client?.name}'s {new Date(project.reportingPeriodEnd).getFullYear()} Greenhouse Gas ("GHG") Emissions
                Report presents the GHG emissions inventory for the year ended{" "}
                <strong>{project.reportingPeriodEnd}</strong>. All information in this Report is provided for
                the reporting period <strong>{project.reportingPeriodStart}</strong> to{" "}
                <strong>{project.reportingPeriodEnd}</strong>, unless otherwise noted.
              </p>

              <div>
                <p className="font-semibold mb-1">GHG Protocol</p>
                <p className="text-muted-foreground">
                  The GHG Protocol: A Corporate Accounting and Reporting Standard (Revised Edition) provides a
                  consistent standard for companies to measure and report GHG emissions. {client?.name} has adopted
                  this standard for measuring and reporting GHG emissions associated with its operations.
                </p>
              </div>

              <div>
                <p className="font-semibold mb-1">Management's Assertion</p>
                <p className="text-muted-foreground">
                  Management of {client?.name} is responsible for the completeness, accuracy, and validity of the
                  disclosures included in this Report for the year ended {project.reportingPeriodEnd}. Management
                  is also responsible for the collection, quantification, and presentation of the information
                  included in this Report and for the selection of the criteria, which management believe provides
                  an objective basis for measurement and reporting. Management of {client?.name} asserts that this
                  GHG Emissions Report is presented in accordance with the{" "}
                  {project.methodology || "GHG Protocol Corporate Standard"}.
                </p>
              </div>

              <div>
                <p className="font-semibold mb-1">Sign-off status</p>
                <p className="text-muted-foreground">
                  {project.lockedAt ? (
                    <>This inventory has been <strong>signed off and locked</strong>. The person responsible has
                    confirmed the figures are correct and complete, and the inventory is closed to further edits.</>
                  ) : project.submittedAt ? (
                    <>This inventory has been <strong>submitted for sign-off</strong> and is awaiting final approval.
                    The figures below are a draft pending confirmation.</>
                  ) : (
                    <>This inventory is in <strong>draft</strong>. It has not yet been signed off, so the figures
                    below may change before they are confirmed.</>
                  )}
                </p>
                {verification && verification.summary.total > 0 && (
                  <p className="text-muted-foreground mt-2" data-testid="text-report-double-check">
                    An automated data check independently re-validated each entry's underlying data
                    (calculation, completeness, evidence, and plausibility):{" "}
                    <strong>
                      {Math.round((verification.summary.verified / verification.summary.total) * 100)}% of entries
                      passed cleanly
                    </strong>{" "}
                    across all scopes —{" "}
                    <strong>{verification.summary.verified}</strong> passed,{" "}
                    <strong>{verification.summary.review}</strong> flagged for review, and{" "}
                    <strong>{verification.summary.failed}</strong> failed.
                  </p>
                )}
              </div>

              <div className="rounded-md bg-muted/30 border p-4 text-xs text-muted-foreground leading-relaxed">
                <strong className="text-foreground">Important Notes &amp; Limitations: </strong>
                This Report includes non-financial metrics that are subject to measurement uncertainties resulting
                from limitations inherent in the nature and methodologies used for determining such data. The selection
                of different but acceptable measurement techniques, including estimation, can result in materially
                different measurements. {client?.name} reserves the right to update its measurement and estimation
                techniques and methodologies in the future.
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Approach to Measuring */}
        <Card>
          <CardContent className="p-8 space-y-6">
            <h3 className="text-lg font-semibold border-b pb-3">Approach to Measuring GHG Emissions</h3>

            <div className="space-y-5 text-sm">
              <div>
                <p className="font-semibold mb-2">Organizational Boundary</p>
                <p className="text-muted-foreground leading-relaxed">
                  {client?.name}{client?.industry ? `, operating in the ${client.industry} sector` : ""}, applies an
                  operational control boundary for GHG emissions reporting, as per the GHG Protocol. This means
                  the inventory includes 100% of emissions from operations over which {client?.name} has operational
                  control, regardless of financial ownership.
                  {client?.country ? ` Operations are based in ${client.country}.` : ""}
                </p>
              </div>

              {project.baselineYear && (
                <div>
                  <p className="font-semibold mb-2">Base Year</p>
                  <p className="text-muted-foreground leading-relaxed">
                    {client?.name} has established <strong>{project.baselineYear}</strong> as its base year for
                    emissions reporting. Since emissions in subsequent years are measured relative to this baseline,
                    there are specific circumstances under which the baseline or reported emissions for later years
                    may be recalculated. These include, but are not limited to, structural changes to the
                    organisation, acquisitions or divestitures, or updates to methodologies and data sources. In
                    each instance of recalculation, the original and revised emissions figures will be disclosed.
                  </p>
                </div>
              )}

              <div>
                <p className="font-semibold mb-2">Reported Emissions</p>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  This Report includes the following emission categories, where data is available:
                </p>
                <ul className="space-y-1 text-muted-foreground ml-4">
                  {scope1Entries.length > 0 && (
                    <li>• <strong className="text-foreground">Scope 1</strong> — Direct emissions from stationary combustion, mobile combustion, and fugitive/refrigerant sources</li>
                  )}
                  {scope2Entries.length > 0 && (
                    <li>• <strong className="text-foreground">Scope 2</strong> — Indirect emissions from purchased electricity and heat, reported using the dual location-based and market-based methodology</li>
                  )}
                  {hasScope3 && (
                    <li>• <strong className="text-foreground">Scope 3</strong> — Value chain emissions across{" "}
                      {new Set(scope3Entries.map(e => e.scopeCategory)).size} upstream and downstream categories
                    </li>
                  )}
                </ul>
                <p className="text-muted-foreground mt-2 leading-relaxed">
                  To convert GHG emissions into CO₂ equivalents ("CO₂e"), this inventory uses the most appropriate
                  100-year Global Warming Potentials ("GWPs") from the IPCC Assessment Reports ({gwpSources}).
                  Where gas-by-gas breakdowns are available, GWPs from the relevant IPCC Assessment Report are applied.
                  In other cases, the GWPs embedded in the available emission factors are used.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Methodology */}
        <Card>
          <CardContent className="p-8 space-y-6">
            <h3 className="text-lg font-semibold border-b pb-3">Methodology</h3>
            <p className="text-sm text-muted-foreground">
              This section provides a description of the approach used to calculate emissions for each Scope in the
              current reporting year. A summary of emission factor sources is provided in the Appendix.
            </p>

            <div className="space-y-5 text-sm">
              {scope1Entries.length > 0 && (
                <div>
                  <p className="font-semibold mb-2">Scope 1</p>
                  <p className="text-muted-foreground leading-relaxed mb-2">
                    Scope 1 emissions include direct emissions from stationary fuel combustion, mobile fuel
                    combustion, and fugitive refrigerant releases.
                  </p>
                  <ul className="space-y-1 text-muted-foreground ml-4">
                    <li>• <strong className="text-foreground">Fuel combustion:</strong> Emissions calculated using actual fuel consumption data multiplied by verified mass-balance emission factors from recognised sources (EPA, IPCC 2006, DEFRA 2025).</li>
                    <li>• <strong className="text-foreground">Mobile combustion:</strong> Fleet fuel consumption data applied against vehicle-type emission factors for petrol and diesel.</li>
                    {scope1Entries.some(e => e.scopeCategory === "fugitive_emissions") && (
                      <li>• <strong className="text-foreground">Fugitive emissions:</strong> Refrigerant leakage estimated from service records and applied against IPCC AR5/AR6 Global Warming Potential values for each refrigerant type.</li>
                    )}
                  </ul>
                </div>
              )}

              {scope2Entries.length > 0 && (
                <div>
                  <p className="font-semibold mb-2">Scope 2</p>
                  <p className="text-muted-foreground leading-relaxed mb-2">
                    Scope 2 emissions include indirect emissions from the consumption of purchased electricity and heat.
                    {client?.name} reports Scope 2 emissions using the GHG Protocol's dual-reporting methodology:
                  </p>
                  <ul className="space-y-1 text-muted-foreground ml-4">
                    <li>• <strong className="text-foreground">Location-based:</strong> Reflecting the average emissions intensity of the electricity grids where consumption occurs, using national or regional grid factors from EPA eGRID, IEA, DEFRA, or equivalent national sources.</li>
                    {hasMarketBased && (
                      <li>• <strong className="text-foreground">Market-based:</strong> Reflecting emissions associated with electricity purchased through specific contracts, including Renewable Energy Certificates (RECs/GOs), Power Purchase Agreements (PPAs), green tariffs, and residual mix factors.</li>
                    )}
                  </ul>
                </div>
              )}

              {hasScope3 && (
                <div>
                  <p className="font-semibold mb-2">Scope 3</p>
                  <p className="text-muted-foreground leading-relaxed mb-2">
                    This Report includes upstream Scope 3 emissions across the categories identified as relevant to
                    {" "}{client?.name}'s operations. Several methodologies are used:
                  </p>
                  <ul className="space-y-1 text-muted-foreground ml-4">
                    {scope3ByCategory.map(([key, data]) => (
                      <li key={key}>
                        • <strong className="text-foreground">{data.label}:</strong>{" "}
                        Calculated using activity-based or spend-based emission factors (Emission Factors Hub 2026, UK DESNZ 2026, or US Supply Chain GHG factors) as recorded on each entry.
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <p className="font-semibold mb-2">Data Quality</p>
                <div className="flex flex-wrap gap-3">
                  {Object.entries(dataQualitySummary).map(([q, count]) => (
                    <div key={q} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant="outline" className="text-xs">{q.charAt(0).toUpperCase() + q.slice(1)}</Badge>
                      <span>{count} {count === 1 ? "entry" : "entries"}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Exhibit A: Scope 1 & 2 */}
        <Card>
          <CardContent className="p-8 space-y-4">
            <div>
              <h3 className="text-lg font-semibold" data-testid="text-exhibit-a">
                Exhibit A: Scope 1 and Scope 2 GHG Emissions
              </h3>
              <p className="text-xs text-muted-foreground mt-1">in metric tons of CO₂ equivalents (tCO₂e)</p>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[45%]">Category</TableHead>
                    <TableHead className="text-right">tCO₂e</TableHead>
                    <TableHead className="text-right">kgCO₂e</TableHead>
                    <TableHead className="text-right">% of Grand Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* Scope 1 */}
                  <TableRow className="font-semibold bg-muted/20" data-testid="row-scope1-total">
                    <TableCell>Scope 1 — Direct Emissions</TableCell>
                    <TableCell className="text-right">{fmtT(scope1Total)}</TableCell>
                    <TableCell className="text-right">{fmt(scope1Total)}</TableCell>
                    <TableCell className="text-right">{pct(scope1Total, grandTotalLocation)}</TableCell>
                  </TableRow>
                  {scopeCategories[1].map((cat) => {
                    const catEntries = scope1Entries.filter((e) => e.scopeCategory === cat.key);
                    if (catEntries.length === 0) return null;
                    const catTotal = catEntries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
                    return (
                      <TableRow key={cat.key} className="text-muted-foreground">
                        <TableCell className="pl-8 text-sm">{cat.label}</TableCell>
                        <TableCell className="text-right text-sm">{fmtT(catTotal)}</TableCell>
                        <TableCell className="text-right text-sm">{fmt(catTotal)}</TableCell>
                        <TableCell className="text-right text-sm">{pct(catTotal, grandTotalLocation)}</TableCell>
                      </TableRow>
                    );
                  })}

                  <TableRow><TableCell colSpan={4} className="h-2 p-0 border-t" /></TableRow>

                  {/* Scope 2 */}
                  <TableRow className="font-semibold bg-muted/20" data-testid="row-scope2-location">
                    <TableCell>Scope 2 — Location-based</TableCell>
                    <TableCell className="text-right">{fmtT(scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">{fmt(scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">{pct(scope2LocationTotal, grandTotalLocation)}</TableCell>
                  </TableRow>
                  {hasMarketBased && (
                    <TableRow className="font-semibold bg-muted/10" data-testid="row-scope2-market">
                      <TableCell>Scope 2 — Market-based <sup>1</sup></TableCell>
                      <TableCell className="text-right">{fmtT(scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">{fmt(scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">—</TableCell>
                    </TableRow>
                  )}
                  {scopeCategories[2].map((cat) => {
                    const catEntries = scope2Entries.filter((e) => e.scopeCategory === cat.key);
                    if (catEntries.length === 0) return null;
                    const catTotal = catEntries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
                    return (
                      <TableRow key={cat.key} className="text-muted-foreground">
                        <TableCell className="pl-8 text-sm">{cat.label}</TableCell>
                        <TableCell className="text-right text-sm">{fmtT(catTotal)}</TableCell>
                        <TableCell className="text-right text-sm">{fmt(catTotal)}</TableCell>
                        <TableCell className="text-right text-sm">{pct(catTotal, grandTotalLocation)}</TableCell>
                      </TableRow>
                    );
                  })}

                  <TableRow><TableCell colSpan={4} className="h-2 p-0 border-t" /></TableRow>

                  {/* Totals */}
                  <TableRow className="font-bold bg-muted/40" data-testid="row-total-location">
                    <TableCell>Total Scope 1 + 2 (Location-based)</TableCell>
                    <TableCell className="text-right">{fmtT(scope1Total + scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">{fmt(scope1Total + scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">—</TableCell>
                  </TableRow>
                  {hasMarketBased && (
                    <TableRow className="font-bold bg-muted/30" data-testid="row-total-market">
                      <TableCell>Total Scope 1 + 2 (Market-based)</TableCell>
                      <TableCell className="text-right">{fmtT(scope1Total + scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">{fmt(scope1Total + scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">—</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {hasMarketBased && (
              <p className="text-xs text-muted-foreground border-t pt-3">
                <sup>1</sup> Market-based Scope 2 reflects contractual instruments including RECs, GOs, EACs, PPAs,
                and green tariffs. Where renewable certificates are applied, a zero or reduced emission factor is used.
                Residual mix factors are applied for remaining non-contractual electricity consumption where available.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Exhibit B: Scope 3 */}
        {hasScope3 && (
          <Card>
            <CardContent className="p-8 space-y-4">
              <div>
                <h3 className="text-lg font-semibold" data-testid="text-exhibit-b">
                  Exhibit B: Scope 3 GHG Emissions
                </h3>
                <p className="text-xs text-muted-foreground mt-1">in metric tons of CO₂ equivalents (tCO₂e)</p>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[45%]">Category</TableHead>
                      <TableHead className="text-right">tCO₂e</TableHead>
                      <TableHead className="text-right">kgCO₂e</TableHead>
                      <TableHead className="text-right">% of Scope 3</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scope3ByCategory.map(([key, data]) => (
                      <TableRow key={key} data-testid={`row-scope3-${key}`}>
                        <TableCell className="text-sm">{data.label}</TableCell>
                        <TableCell className="text-right text-sm">{fmtT(data.total)}</TableCell>
                        <TableCell className="text-right text-sm">{fmt(data.total)}</TableCell>
                        <TableCell className="text-right text-sm">{pct(data.total, scope3Total)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow><TableCell colSpan={4} className="h-2 p-0 border-t" /></TableRow>
                    <TableRow className="font-bold bg-muted/40" data-testid="row-scope3-total">
                      <TableCell>Total Scope 3</TableCell>
                      <TableCell className="text-right">{fmtT(scope3Total)}</TableCell>
                      <TableCell className="text-right">{fmt(scope3Total)}</TableCell>
                      <TableCell className="text-right">100.0%</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Summary */}
        <Card>
          <CardContent className="p-8 space-y-4">
            <h3 className="text-lg font-semibold border-b pb-3">GHG Emissions Summary</h3>
            <p className="text-xs text-muted-foreground">Grand total in metric tons of CO₂ equivalents (tCO₂e)</p>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[45%]">Scope</TableHead>
                    <TableHead className="text-right">tCO₂e</TableHead>
                    <TableHead className="text-right">kgCO₂e</TableHead>
                    <TableHead className="text-right">% of Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow data-testid="row-summary-scope1">
                    <TableCell>Scope 1 — Direct Emissions</TableCell>
                    <TableCell className="text-right">{fmtT(scope1Total)}</TableCell>
                    <TableCell className="text-right">{fmt(scope1Total)}</TableCell>
                    <TableCell className="text-right">{pct(scope1Total, grandTotalLocation)}</TableCell>
                  </TableRow>
                  <TableRow data-testid="row-summary-scope2">
                    <TableCell>Scope 2 — Location-based</TableCell>
                    <TableCell className="text-right">{fmtT(scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">{fmt(scope2LocationTotal)}</TableCell>
                    <TableCell className="text-right">{pct(scope2LocationTotal, grandTotalLocation)}</TableCell>
                  </TableRow>
                  {hasMarketBased && (
                    <TableRow data-testid="row-summary-scope2-market">
                      <TableCell>Scope 2 — Market-based</TableCell>
                      <TableCell className="text-right">{fmtT(scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">{fmt(scope2MarketTotal + scope2LocationOnlyTotal)}</TableCell>
                      <TableCell className="text-right">—</TableCell>
                    </TableRow>
                  )}
                  {hasScope3 && (
                    <TableRow data-testid="row-summary-scope3">
                      <TableCell>Scope 3 — Value Chain</TableCell>
                      <TableCell className="text-right">{fmtT(scope3Total)}</TableCell>
                      <TableCell className="text-right">{fmt(scope3Total)}</TableCell>
                      <TableCell className="text-right">{pct(scope3Total, grandTotalLocation)}</TableCell>
                    </TableRow>
                  )}
                  <TableRow><TableCell colSpan={4} className="h-2 p-0 border-t" /></TableRow>
                  <TableRow className="font-bold bg-muted/40" data-testid="row-summary-grand-total">
                    <TableCell>Grand Total (Location-based)</TableCell>
                    <TableCell className="text-right">{fmtT(grandTotalLocation)}</TableCell>
                    <TableCell className="text-right">{fmt(grandTotalLocation)}</TableCell>
                    <TableCell className="text-right">100.0%</TableCell>
                  </TableRow>
                  {hasMarketBased && (
                    <TableRow className="font-bold bg-muted/30">
                      <TableCell>Grand Total (Market-based)</TableCell>
                      <TableCell className="text-right">{fmtT(grandTotalMarket)}</TableCell>
                      <TableCell className="text-right">{fmt(grandTotalMarket)}</TableCell>
                      <TableCell className="text-right">—</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Data double-check breakdown (automated, not a human sign-off) */}
            {verification && verification.summary.total > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t">
                {[
                  { label: "Passed cleanly", count: verification.summary.verified, color: "text-green-600 dark:text-green-400" },
                  { label: "Flagged for review", count: verification.summary.review, color: "text-amber-600 dark:text-amber-400" },
                  { label: "Failed the check", count: verification.summary.failed, color: "text-red-600 dark:text-red-400" },
                  { label: "Total Entries", count: totalEntries, color: "text-foreground" },
                ].map(s => (
                  <div key={s.label} className="text-center p-3 rounded-md border">
                    <p className={`text-xl font-bold ${s.color}`} >{s.count}</p>
                    <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="pt-4 border-t">
                <div className="text-center p-3 rounded-md border max-w-[12rem] mx-auto">
                  <p className="text-xl font-bold text-foreground">{totalEntries}</p>
                  <p className="text-xs text-muted-foreground mt-1">Total Entries</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Appendix */}
        {efSourceSummary.length > 0 && (
          <Card>
            <CardContent className="p-8 space-y-4">
              <div>
                <h3 className="text-lg font-semibold" data-testid="text-appendix">
                  Appendix: GHG Emission Factor Sources
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Summary of emission factor references applied in this inventory
                </p>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>GHG Emissions Category</TableHead>
                      <TableHead>Emission Factor Reference</TableHead>
                      <TableHead>Year</TableHead>
                      <TableHead>GWP Used</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {efSourceSummary.map((s, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-sm">{Array.from(s.categories).join(", ")}</TableCell>
                        <TableCell className="text-sm font-medium">{s.source}</TableCell>
                        <TableCell className="text-sm">{s.year || "—"}</TableCell>
                        <TableCell className="text-sm">
                          <Badge variant="outline" className="text-xs">{s.gwp}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <p className="text-xs text-muted-foreground border-t pt-3">
                Emission factors were sourced from publicly available, peer-reviewed databases maintained by
                government agencies and international bodies. All factors are expressed in kgCO₂e per unit of
                activity. Full factor details, including gas-level breakdowns (CO₂, CH₄, N₂O) where available,
                are accessible in the underlying data export.
              </p>
            </CardContent>
          </Card>
        )}

        <HistoricalCalculations entries={entries || []} factors={factors} />

        {/* Footer */}
        <div className="text-center text-xs text-muted-foreground py-6 border-t space-y-1">
          <p>Report Reference: <span className="font-mono">{refNo}</span></p>
          <p>Generated on {reportDate}</p>
          <p>Prepared using Headwaters Carbon Accounting · Eddy Out Sustainability Consulting</p>
          <p>Methodology: {project.methodology || "GHG Protocol Corporate Standard"}</p>
          <p className="mt-3">
            <Link href={`/projects/${id}/audit-document`}>
              <span className="text-primary hover:underline cursor-pointer">
                View full Audit Trail Document
              </span>
            </Link>
          </p>
        </div>

      </div>
    </div>
  );
}
