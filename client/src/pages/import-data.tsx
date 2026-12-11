import { useState, useCallback, useEffect } from "react";
import * as XLSX from "xlsx";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { Link, useSearch } from "wouter";
import {
  Upload,
  FileSpreadsheet,
  FileText,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Download,
  Pencil,
  Trash2,
  CheckCircle,
  Info,
  Tag,
  ChevronDown,
  ChevronUp,
  Sparkles,
  BookOpen,
  X,
  Check,
} from "lucide-react";
import { motion, AnimatePresence, useMotionValue, useTransform } from "framer-motion";
import { Progress } from "@/components/ui/progress";
import type { Project, EmissionFactor } from "@shared/schema";
import { scopeCategories } from "@shared/schema";
import { FactorSearchDialog } from "@/components/factor-search-dialog";
import TelemetryImportTab from "@/components/telemetry-import-tab";
import { FeedsCard } from "@/components/feeds-card";
import { Radio } from "lucide-react";
import { importedActivityForCountry } from "@/lib/import-activity-units";
import { activityUnitsCompatible, convertActivity, isUSCountry } from "@shared/activity-units";
import { ActivityConversion } from "@/components/activity-input-guidance";
import { InventoryProjectNav, ProjectAccessNotice } from "@/components/inventory-workspace";
import { projectSelectionState, workflowLinks } from "@/lib/inventory-workflow";

// ─── CSV TYPES & HELPERS ────────────────────────────────────────────────────

type CSVRow = Record<string, string>;

interface ColumnMappingDef {
  key: string;
  label: string;
  required: boolean;
  question: string;
  why: string;
  defaultOptions?: Array<{ value: string; label: string }>;
}

const REQUIRED_FIELD_KEYS = ["description", "scope", "scopeCategory", "activityData", "activityUnit"] as const;

const COLUMN_MAPPINGS: ColumnMappingDef[] = [
  {
    key: "description",
    label: "Description",
    required: true,
    question: "Which column describes each activity?",
    why: "A short label for this emission source — e.g. 'Office natural gas' or 'Company car diesel'. It appears in your emissions register.",
  },
  {
    key: "scope",
    label: "GHG Scope",
    required: true,
    question: "Which column has the GHG scope number?",
    why: "Scope 1 = direct emissions you control, Scope 2 = purchased electricity/heat, Scope 3 = supply chain. Must be 1, 2, or 3.",
    defaultOptions: [
      { value: "1", label: "Scope 1 — Direct emissions (fuel, vehicles, refrigerants)" },
      { value: "2", label: "Scope 2 — Purchased electricity / heat" },
      { value: "3", label: "Scope 3 — Supply chain, travel, waste" },
    ],
  },
  {
    key: "scopeCategory",
    label: "Emission Category",
    required: true,
    question: "Which column has the emission category?",
    why: "The specific sub-type of activity — used to structure your GHG Protocol report correctly.",
    defaultOptions: [
      ...scopeCategories[1].map(c => ({ value: c.key, label: `S1: ${c.label}` })),
      ...scopeCategories[2].map(c => ({ value: c.key, label: `S2: ${c.label}` })),
      ...scopeCategories[3].map(c => ({ value: c.key, label: `S3: ${c.label}` })),
    ],
  },
  {
    key: "activityData",
    label: "Quantity",
    required: true,
    question: "Which column has the quantity consumed?",
    why: "The raw amount — litres of fuel, kWh of electricity, km driven, tonnes of waste. Headwaters multiplies this by the emission factor to get CO2e.",
  },
  {
    key: "activityUnit",
    label: "Unit of Measure",
    required: true,
    question: "Which column has the unit of measure?",
    why: "The unit that goes with the quantity — e.g. kWh, litres, km, tonnes. Must match the emission factor you use.",
  },
  {
    key: "totalCo2e",
    label: "Pre-calculated CO2e",
    required: false,
    question: "Which column has the emissions total (kgCO2e)?",
    why: "If your file already has emissions calculated, map this column and Headwaters won't recalculate. Takes precedence over a custom factor.",
  },
  {
    key: "customEmissionFactor",
    label: "Emission Factor",
    required: false,
    question: "Which column has a custom emission factor?",
    why: "A factor in kgCO2e per unit — Headwaters will multiply this by the quantity. Useful if you have supplier-specific factors.",
  },
  {
    key: "customFactorSource",
    label: "Factor Source",
    required: false,
    question: "Which column names the source of the emission factor?",
    why: "e.g. 'DESNZ 2026' or 'Supplier EPD'. Recorded in the audit trail to satisfy GHG Protocol documentation requirements.",
  },
  {
    key: "dataQuality",
    label: "Data Quality",
    required: false,
    question: "Which column has the data quality rating?",
    why: "measured / calculated / estimated — tells auditors how reliable each figure is. Affects your overall data quality score.",
  },
  {
    key: "cost",
    label: "Cost",
    required: false,
    question: "Which column has the cost of this activity?",
    why: "Tracks spending alongside emissions — useful for carbon intensity per £/$ reporting.",
  },
  {
    key: "costCurrency",
    label: "Currency",
    required: false,
    question: "Which column has the currency code?",
    why: "e.g. USD, GBP, EUR. Stored with the cost for multi-currency inventories.",
  },
  {
    key: "notes",
    label: "Notes",
    required: false,
    question: "Which column has notes or comments?",
    why: "Any extra context, caveats, or clarifications for this row — visible in the data register.",
  },
  {
    key: "evidenceReference",
    label: "Evidence Reference",
    required: false,
    question: "Which column has an invoice or document reference?",
    why: "Invoice number, meter reading ID, or report ref — proves the data in an external audit.",
  },
  {
    key: "percentageSplit",
    label: "% Allocation",
    required: false,
    question: "Which column has a percentage allocation?",
    why: "If one activity is shared across projects, enter what % to allocate here (0–100).",
  },
  {
    key: "splitNotes",
    label: "Allocation Notes",
    required: false,
    question: "Which column explains the allocation?",
    why: "Describes how and why the % split was made — required for transparency in shared-cost accounting.",
  },
];

function parseCSV(text: string): { headers: string[]; rows: CSVRow[] } {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length === 0) return { headers: [], rows: [] };
  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        result.push(current.trim()); current = "";
      } else { current += ch; }
    }
    result.push(current.trim());
    return result;
  };
  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const values = parseLine(line);
    const row: CSVRow = {};
    headers.forEach((h, i) => { row[h] = values[i] || ""; });
    return row;
  });
  return { headers, rows };
}

function aoaToRows(aoa: any[][]): { headers: string[]; rows: CSVRow[] } {
  const nonEmpty = (aoa || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };
  const headers = nonEmpty[0].map((h) => String(h ?? "").trim());
  const rows = nonEmpty.slice(1).map((r) => {
    const row: CSVRow = {};
    headers.forEach((h, i) => { row[h] = String(r[i] ?? "").trim(); });
    return row;
  });
  return { headers, rows };
}

function autoMapColumns(csvHeaders: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  // Drop a trailing unit annotation in parentheses before matching, so the
  // template's own "Total CO2e (kgCO2e)" normalizes to "totalco2e" and maps.
  const normalized = csvHeaders.map(h => h.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, ""));
  const autoMap: Record<string, string[]> = {
    description: ["description", "desc", "activity", "activitydescription", "source", "emissionsource", "name"],
    scope: ["scope", "ghgscope", "emissionscope"],
    scopeCategory: ["scopecategory", "category", "subcategory", "type", "emissioncategory", "ghgcategory"],
    activityData: ["activitydata", "quantity", "amount", "value", "consumption", "usage", "volume"],
    activityUnit: ["activityunit", "unit", "units", "uom", "measure"],
    totalCo2e: ["totalco2e", "co2e", "emissions", "totalemissions", "kgco2e", "tco2e", "co2emissions", "ghgemissions"],
    customEmissionFactor: ["emissionfactor", "factor", "ef", "customfactor", "customemissionfactor"],
    customFactorSource: ["factorsource", "source", "efsource", "customfactorsource", "datasource"],
    dataQuality: ["dataquality", "quality", "tier", "dataqualitytier"],
    cost: ["cost", "price", "spend", "expenditure"],
    costCurrency: ["currency", "costcurrency", "curr"],
    notes: ["notes", "comments", "remarks", "additionalinfo"],
    evidenceReference: ["evidence", "reference", "evidencereference", "proof", "document"],
    percentageSplit: ["split", "percentage", "percentagesplit", "allocation", "share"],
    splitNotes: ["splitnotes", "allocationnotes"],
  };
  for (const [field, aliases] of Object.entries(autoMap)) {
    for (let i = 0; i < normalized.length; i++) {
      if (aliases.includes(normalized[i]) && !Object.values(mapping).includes(csvHeaders[i])) {
        mapping[field] = csvHeaders[i];
        break;
      }
    }
  }
  return mapping;
}

type ValidationIssue = { row: number; field: string; message: string; severity: "error" | "warning" };

function getField(row: CSVRow, field: string, colMap: Record<string, string>, defaults: Record<string, string>): string {
  if (colMap[field]) return row[colMap[field]] ?? "";
  return defaults[field] ?? "";
}

function validateRows(rows: CSVRow[], mapping: Record<string, string>, defaults: Record<string, string>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const allScopeKeys: string[] = [
    ...scopeCategories[1].map(c => c.key),
    ...scopeCategories[2].map(c => c.key),
    ...scopeCategories[3].map(c => c.key),
  ];
  rows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const desc = getField(row, "description", mapping, defaults);
    if (!desc) issues.push({ row: rowNum, field: "description", message: "Missing description", severity: "error" });
    const scopeVal = getField(row, "scope", mapping, defaults);
    if (!scopeVal || ![1, 2, 3].includes(parseInt(scopeVal))) {
      issues.push({ row: rowNum, field: "scope", message: `Invalid scope "${scopeVal}"`, severity: "error" });
    }
    const cat = getField(row, "scopeCategory", mapping, defaults);
    if (!cat) issues.push({ row: rowNum, field: "scopeCategory", message: "Missing category", severity: "error" });
    else if (!allScopeKeys.includes(cat)) issues.push({ row: rowNum, field: "scopeCategory", message: `Unknown category "${cat}"`, severity: "warning" });
    const actData = getField(row, "activityData", mapping, defaults);
    if (!actData || isNaN(Number(actData))) issues.push({ row: rowNum, field: "activityData", message: `Invalid activity data "${actData}"`, severity: "error" });
    const unit = getField(row, "activityUnit", mapping, defaults);
    if (!unit) issues.push({ row: rowNum, field: "activityUnit", message: "Missing unit", severity: "error" });
    const co2e = getField(row, "totalCo2e", mapping, defaults);
    const ef = getField(row, "customEmissionFactor", mapping, defaults);
    // A CSV row has no library factor to fall back on, so without either a
    // pre-calculated total or a custom factor the server cannot compute
    // emissions and skips it. Flag it as a skipped row here so the count the
    // user sees up front matches what actually imports.
    if (!co2e && !ef) issues.push({ row: rowNum, field: "totalCo2e", message: "No emissions total or factor — add a value in “Total CO2e (kgCO2e)” or “Custom Emission Factor” to import this row", severity: "error" });
  });
  return issues;
}

const CSV_STEPS = [
  { key: "upload", label: "Upload" },
  { key: "map", label: "Map" },
  { key: "validate", label: "Validate" },
  { key: "complete", label: "Complete" },
] as const;

// ─── PDF TYPES ──────────────────────────────────────────────────────────────

interface ExtractedEntry {
  description: string;
  scope: 1 | 2 | 3;
  scopeCategory: string;
  activityData: number;
  activityUnit: string;
  totalCo2e?: number;
  emissionFactorId?: string;
  assignedFactor?: EmissionFactor;
  customEmissionFactor?: number;
  customFactorUnit?: string;
  customFactorSource?: string;
  dataQuality: "measured" | "calculated" | "estimated";
  evidenceReference?: string;
  notes?: string;
  confidence: "high" | "medium" | "low";
  extractedFrom: string;
}

const PDF_STEPS = [
  { key: "upload", label: "Upload" },
  { key: "analyzing", label: "Analyzing" },
  { key: "confirm", label: "Confirm" },
  { key: "complete", label: "Complete" },
] as const;

const allScopeCategoryKeys = [
  ...scopeCategories[1].map(c => c.key),
  ...scopeCategories[2].map(c => c.key),
  ...scopeCategories[3].map(c => c.key),
];

const allScopeCategoryLabels: Record<string, string> = {};
for (const scope of [1, 2, 3] as const) {
  for (const cat of scopeCategories[scope]) {
    allScopeCategoryLabels[cat.key] = cat.label;
  }
}

function confidenceBadge(c: "high" | "medium" | "low") {
  if (c === "high") return <Badge className="text-[10px] px-1.5 py-0 bg-green-600">High</Badge>;
  if (c === "medium") return <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-yellow-500 text-yellow-600">Medium</Badge>;
  return <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-red-400 text-red-500">Low</Badge>;
}

// ─── MAIN COMPONENT ─────────────────────────────────────────────────────────

export default function ImportData() {
  const [mode, setMode] = useState<"csv" | "pdf" | "telemetry">("csv");

  // CSV state
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [csvStep, setCsvStep] = useState<"upload" | "map" | "validate" | "complete">("upload");
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<CSVRow[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [defaultMappings, setDefaultMappings] = useState<Record<string, string>>({});
  const [showOptional, setShowOptional] = useState(false);
  const [csvProjectId, setCsvProjectId] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  // One-card-at-a-time review of the rows that need a look before import.
  const [reviewIndex, setReviewIndex] = useState(0);
  const [skippedRows, setSkippedRows] = useState<Set<number>>(new Set());
  const dragX = useMotionValue(0);
  const keepGlow = useTransform(dragX, [30, 140], [0, 1]);
  const skipGlow = useTransform(dragX, [-140, -30], [1, 0]);
  const [importResults, setImportResults] = useState<{ imported: number; errors: number; projectId: string } | null>(null);

  // PDF state
  const [pdfStep, setPdfStep] = useState<"upload" | "analyzing" | "confirm" | "complete">("upload");
  const [pdfProjectId, setPdfProjectId] = useState<string>("");
  const [pdfFileName, setPdfFileName] = useState<string>("");
  const [pdfEntries, setPdfEntries] = useState<ExtractedEntry[]>([]);
  const [pdfResults, setPdfResults] = useState<{ imported: number; errors: number; projectId: string } | null>(null);
  const [interruptedProjectId, setInterruptedProjectId] = useState("");
  const [removedRows, setRemovedRows] = useState<Set<number>>(new Set());
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [textPreview, setTextPreview] = useState<string>("");
  const [factorDialogIdx, setFactorDialogIdx] = useState<number | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const { toast } = useToast();
  const { canWrite } = useAuth();
  const { data: projects, isError: projectsFailed, isPending: projectsPending, refetch: retryProjects } = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const csvCountry = projects?.find(p => p.id === csvProjectId)?.country;
  const pdfCountry = projects?.find(p => p.id === pdfProjectId)?.country;
  useEffect(() => {
    if (!pdfCountry) return;
    setPdfEntries(entries => entries.map(entry => importedActivityForCountry(entry, pdfCountry)));
  }, [pdfCountry]);

  // Preselect project & mode from query params (e.g. from a project's Add Entry dialog)
  const search = useSearch();
  const returnTo = new URLSearchParams(search).get("returnTo") ?? null;
  useEffect(() => {
    const params = new URLSearchParams(search);
    const m = params.get("mode");
    if (m === "pdf" || m === "csv" || m === "telemetry") setMode(m);
    const proj = params.get("project");
    if (proj) {
      setCsvProjectId(proj);
      setPdfProjectId(proj);
    }
  }, [search]);

  // ── CSV mutations ──
  const importMutation = useMutation({
    mutationFn: async (entries: any[]) => {
      const CHUNK = 100;
      let imported = 0;
      let errorCount = 0;
      setImportProgress({ done: 0, total: entries.length });
      for (let i = 0; i < entries.length; i += CHUNK) {
        const chunk = entries.slice(i, i + CHUNK);
        const res = await apiRequest("POST", "/api/emission-entries/bulk", { entries: chunk });
        const data = await res.json();
        imported += data.imported ?? 0;
        errorCount += data.errors?.length ?? 0;
        setImportProgress({ done: Math.min(i + CHUNK, entries.length), total: entries.length });
      }
      setImportProgress(null);
      return { imported, errors: errorCount, projectId: String(entries[0]?.projectId || csvProjectId) };
    },
    onMutate: entries => setInterruptedProjectId(String(entries[0]?.projectId || csvProjectId)),
    onSuccess: (results) => {
      setImportResults(results);
      setCsvStep("complete");
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/audit-logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "data-quality"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "verification"] });
      setInterruptedProjectId("");
      toast({ title: "Import complete", description: `${results.imported} entries imported, ${results.errors} errors` });
      trackEvent("csv_imported", { entries_imported: results.imported, entries_errored: results.errors });
    },
    onError: () => {
      setImportProgress(null);
    },
  });

  // ── PDF mutations ──
  const pdfImportMutation = useMutation({
    mutationFn: async (entries: any[]) => {
      const CHUNK = 100;
      let imported = 0;
      let errorCount = 0;
      setImportProgress({ done: 0, total: entries.length });
      for (let i = 0; i < entries.length; i += CHUNK) {
        const chunk = entries.slice(i, i + CHUNK);
        const res = await apiRequest("POST", "/api/emission-entries/bulk", { entries: chunk });
        const data = await res.json();
        imported += data.imported ?? 0;
        errorCount += data.errors?.length ?? 0;
        setImportProgress({ done: Math.min(i + CHUNK, entries.length), total: entries.length });
      }
      setImportProgress(null);
      return { imported, errors: errorCount, projectId: String(entries[0]?.projectId || pdfProjectId) };
    },
    onMutate: entries => setInterruptedProjectId(String(entries[0]?.projectId || pdfProjectId)),
    onSuccess: (results) => {
      setPdfResults(results);
      setPdfStep("complete");
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/audit-logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "data-quality"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", results.projectId, "verification"] });
      // These extracted records were saved already; do not offer them again as unsaved guided answers.
      if (results.imported > 0) sessionStorage.removeItem(`headwaters.pdf_prefill.${results.projectId}`);
      setInterruptedProjectId("");
      toast({ title: "Import complete", description: `${results.imported} entries imported from PDF` });
      trackEvent("pdf_imported", { entries_imported: results.imported, entries_errored: results.errors });
    },
    onError: () => {
      setImportProgress(null);
    },
  });

  // ── CSV handlers ──
  const loadCSV = (file: File) => {
    setFileName(file.name);
    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      let headers: string[] = [];
      let rows: CSVRow[] = [];
      try {
        if (isExcel) {
          const data = new Uint8Array(ev.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: "array" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "", raw: false });
          ({ headers, rows } = aoaToRows(aoa));
        } else {
          ({ headers, rows } = parseCSV(ev.target?.result as string));
        }
      } catch {
        toast({ title: "Couldn't read file", description: "The file could not be parsed. Please check the format.", variant: "destructive" });
        return;
      }
      if (headers.length === 0) {
        toast({ title: "No columns found", description: "We couldn't find any columns in this file.", variant: "destructive" });
        return;
      }
      const mapped = autoMapColumns(headers);
      setCsvHeaders(headers);
      setCsvRows(rows);
      setColumnMapping(mapped);
      setDefaultMappings({});
      setShowOptional(false);
      // If all 5 required fields are auto-detected, skip straight to validation
      const allRequired = REQUIRED_FIELD_KEYS.every(k => !!mapped[k]);
      if (allRequired) {
        setValidationIssues(validateRows(rows, mapped, {}));
        setReviewIndex(0);
        setSkippedRows(new Set());
        setCsvStep("validate");
        toast({ title: "All columns detected automatically", description: "We recognised every required column — jumping straight to validation." });
      } else {
        setCsvStep("map");
      }
    };
    if (isExcel) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  };

  const handleCSVFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadCSV(file);
  }, []);

  const handleCSVDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) loadCSV(file);
  }, []);

  const handleValidate = () => {
    setValidationIssues(validateRows(csvRows, columnMapping, defaultMappings));
    setReviewIndex(0);
    setSkippedRows(new Set());
    setCsvStep("validate");
  };

  const handleCSVImport = () => {
    if (!csvProjectId) {
      toast({ title: "Select a project first", description: "Choose a target project before importing.", variant: "destructive" });
      return;
    }
    const gf = (row: CSVRow, field: string) => getField(row, field, columnMapping, defaultMappings);
    const errorRows = new Set(validationIssues.filter(i => i.severity === "error").map(e => e.row));
    const entries = csvRows.map((row, idx) => {
      const rowNum = idx + 2;
      if (errorRows.has(rowNum) || skippedRows.has(rowNum)) return null;
      const scope = parseInt(gf(row, "scope") || "1");
      const activityData = parseFloat(gf(row, "activityData") || "0");
      const totalCo2eRaw = gf(row, "totalCo2e");
      const totalCo2e = totalCo2eRaw ? parseFloat(totalCo2eRaw) : undefined;
      const customEFRaw = gf(row, "customEmissionFactor");
      const customEF = customEFRaw ? parseFloat(customEFRaw) : undefined;
      const entry: any = {
        projectId: csvProjectId,
        scope,
        scopeCategory: gf(row, "scopeCategory") || "cat1_purchased_goods",
        description: gf(row, "description") || `Row ${rowNum}`,
        activityData: isNaN(activityData) ? 1 : activityData,
        activityUnit: gf(row, "activityUnit") || "units",
        dataQuality: gf(row, "dataQuality") || "estimated",
        notes: gf(row, "notes") || `Imported from ${fileName}`,
        evidenceReference: gf(row, "evidenceReference") || undefined,
        cost: parseFloat(gf(row, "cost")) || undefined,
        costCurrency: gf(row, "costCurrency") || "USD",
        percentageSplit: parseFloat(gf(row, "percentageSplit")) || undefined,
        splitNotes: gf(row, "splitNotes") || undefined,
      };
      if (totalCo2e && !isNaN(totalCo2e)) {
        entry.totalCo2e = totalCo2e;
        entry.customFactorSource = gf(row, "customFactorSource") || `CSV: ${fileName}`;
      } else if (customEF && !isNaN(customEF)) {
        entry.customEmissionFactor = customEF;
        entry.customFactorSource = gf(row, "customFactorSource") || `CSV: ${fileName}`;
      }
      return entry;
    }).filter(Boolean);
    importMutation.mutate(entries);
  };

  // ── PDF handlers ──
  const handlePDFUpload = async (file: File) => {
    if (!pdfProjectId) {
      toast({ title: "Select a project first", variant: "destructive" });
      return;
    }
    setPdfFileName(file.name);
    setPdfError(null);
    setPdfStep("analyzing");
    setRemovedRows(new Set());
    setEditingRow(null);

    const formData = new FormData();
    formData.append("pdf", file);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    try {
      const res = await fetch("/api/import/pdf", {
        method: "POST",
        body: formData,
        credentials: "include",
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const data = await res.json();
      if (!res.ok) {
        const msg = data.error === "no_data_extracted"
          ? data.message
          : data.message || "Analysis failed";
        setPdfError(msg);
        setPdfStep("upload");
        return;
      }

      setPdfEntries((data.entries ?? []).map((entry: ExtractedEntry) => importedActivityForCountry(entry, pdfCountry)));
      setTextPreview(data.textPreview ?? "");
      setPdfStep("confirm");
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isNetwork = err.name === "TypeError" || err.message === "Failed to fetch";
      const isTimeout = err.name === "AbortError";
      const msg = isTimeout
        ? "The request timed out. Please try again with a smaller file."
        : isNetwork
        ? "Could not reach the server. Please check your connection and try again."
        : err.message || "An unexpected error occurred.";
      setPdfError(msg);
      setPdfStep("upload");
    }
  };

  const handlePDFFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handlePDFUpload(file);
  };

  const handlePDFDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && file.type === "application/pdf") handlePDFUpload(file);
  };

  const updateEntry = (idx: number, field: keyof ExtractedEntry, value: any) => {
    setPdfEntries(prev => prev.map((e, i) => i === idx ? {
      ...e, [field]: value,
      ...(field === "activityUnit" && e.customEmissionFactor != null ? { customFactorUnit: e.customFactorUnit || e.activityUnit } : {}),
    } : e));
  };

  const handlePDFImport = () => {
    const visibleRaw = pdfEntries.filter((_, i) => !removedRows.has(i));
    const incompatible = visibleRaw.find(e => e.assignedFactor && !activityUnitsCompatible(e.activityUnit, e.assignedFactor.unit));
    if (incompatible) {
      toast({ title: "Choose a compatible factor", description: `“${incompatible.description}” uses ${incompatible.activityUnit}, which cannot be converted to its selected factor unit. No rows were imported.`, variant: "destructive" });
      return;
    }
    const incompatibleCustom = visibleRaw.find(e => !e.emissionFactorId && e.customEmissionFactor != null && e.customFactorUnit && !activityUnitsCompatible(e.activityUnit, e.customFactorUnit));
    if (incompatibleCustom) {
      toast({ title: "Custom factor has a different unit", description: `“${incompatibleCustom.description}” needs a compatible activity unit or a published factor with its documented unit.`, variant: "destructive" });
      return;
    }
    const toImport = visibleRaw.map(e => ({
        projectId: pdfProjectId,
        scope: e.scope,
        scopeCategory: e.scopeCategory,
        description: e.description,
        activityData: e.activityData,
        activityUnit: e.activityUnit,
        dataQuality: e.dataQuality,
        evidenceReference: e.evidenceReference,
        notes: e.notes ? `${e.notes} [Extracted from PDF: ${pdfFileName}]` : `Extracted from PDF: ${pdfFileName}`,
        totalCo2e: e.emissionFactorId ? undefined : e.totalCo2e,
        emissionFactorId: e.emissionFactorId || undefined,
        customEmissionFactor: e.emissionFactorId || e.customEmissionFactor == null ? undefined : e.customEmissionFactor * convertActivity(1, e.activityUnit, e.customFactorUnit || e.activityUnit),
        customFactorSource: e.emissionFactorId ? undefined : `${e.customFactorSource || "PDF source"}${e.customFactorUnit && e.customFactorUnit !== e.activityUnit ? `; source factor ${e.customEmissionFactor} kgCO2e/${e.customFactorUnit}, converted to per ${e.activityUnit}` : ""}`,
      }));

    // Store extracted activity values in sessionStorage so guided/quick-questions
    // can pre-fill their input fields when the user returns to the project.
    if (pdfProjectId && visibleRaw.length > 0) {
      const prefill = visibleRaw
        .filter(e => e.scopeCategory && (e.activityData ?? 0) > 0)
        .map(e => ({ scopeCategory: e.scopeCategory, activityData: e.activityData ?? 0, activityUnit: e.activityUnit ?? "", description: e.description }));
      if (prefill.length > 0) {
        sessionStorage.setItem(`headwaters.pdf_prefill.${pdfProjectId}`, JSON.stringify(prefill));
      }
    }

    pdfImportMutation.mutate(toImport);
  };

  const downloadTemplate = () => {
    const headers = ["Description", "Scope", "Scope Category", "Activity Data", "Activity Unit", "Total CO2e (kgCO2e)", "Custom Emission Factor", "Factor Source", "Data Quality", "Cost", "Currency", "Notes", "Evidence Reference"];
    const example = ["Office Electricity", "2", "purchased_electricity", "50000", "kWh", "21500", "", "EPA eGRID 2024", "measured", "6000", "USD", "Annual office consumption", "Utility bill 2024"];
    const csv = headers.join(",") + "\n" + example.join(",") + "\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "headwaters_import_template.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const errorCount = validationIssues.filter(i => i.severity === "error").length;
  const warningCount = validationIssues.filter(i => i.severity === "warning").length;

  // ── CSV review: one card per row that needs a look, decided one at a time ──
  const rowIssues = new Map<number, ValidationIssue[]>();
  for (const iss of validationIssues) rowIssues.set(iss.row, [...(rowIssues.get(iss.row) || []), iss]);
  const flaggedRows = [...rowIssues.entries()]
    .map(([row, issues]) => ({ row, issues, blocking: issues.some(i => i.severity === "error") }))
    .sort((a, b) => a.row - b.row);
  const blockedRowNums = new Set(validationIssues.filter(i => i.severity === "error").map(i => i.row));
  const willImportCount = csvRows.filter((_, idx) => {
    const n = idx + 2;
    return !blockedRowNums.has(n) && !skippedRows.has(n);
  }).length;
  const skippedByUser = flaggedRows.filter(f => !f.blocking && skippedRows.has(f.row)).length;
  const reviewComplete = reviewIndex >= flaggedRows.length;
  const currentFlag = flaggedRows[reviewIndex];
  const csvProjectName = projects?.find(p => p.id === csvProjectId)?.name;

  const rowFields = (rowNum: number) => {
    const row = csvRows[rowNum - 2];
    if (!row) return null;
    const g = (f: string) => getField(row, f, columnMapping, defaultMappings);
    const qty = Number(g("activityData"));
    const unit = g("activityUnit");
    const conv = Number.isFinite(qty) && unit ? importedActivityForCountry({ activityData: qty, activityUnit: unit }, csvCountry) : null;
    return {
      description: g("description") || `Row ${rowNum}`,
      scope: g("scope"),
      category: g("scopeCategory"),
      quantity: g("activityData"),
      unit,
      usEquivalent: conv && conv.activityUnit !== unit ? `${conv.activityData.toLocaleString()} ${conv.activityUnit}` : null,
      total: g("totalCo2e"),
    };
  };

  const advanceReview = () => { dragX.set(0); setReviewIndex(i => i + 1); };
  const keepCurrentRow = () => {
    if (!currentFlag) return;
    setSkippedRows(s => { const n = new Set(s); n.delete(currentFlag.row); return n; });
    advanceReview();
  };
  const skipCurrentRow = () => {
    if (!currentFlag) return;
    setSkippedRows(s => new Set(s).add(currentFlag.row));
    advanceReview();
  };
  const reviewBack = () => { dragX.set(0); setReviewIndex(i => Math.max(0, i - 1)); };

  useEffect(() => {
    if (mode !== "csv" || csvStep !== "validate" || reviewIndex >= flaggedRows.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); keepCurrentRow(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); skipCurrentRow(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, csvStep, reviewIndex, flaggedRows.length]);

  const csvStepIndex = CSV_STEPS.findIndex(s => s.key === csvStep);
  const pdfStepIndex = PDF_STEPS.findIndex(s => s.key === pdfStep);
  const activeSteps = mode === "csv" ? CSV_STEPS : PDF_STEPS;
  const activeStepIndex = mode === "csv" ? csvStepIndex : pdfStepIndex;

  const visibleEntries = pdfEntries.filter((_, i) => !removedRows.has(i));

  const requestedProject = new URLSearchParams(search).get("project");
  const selectionState = projectSelectionState(requestedProject, projects, projectsFailed ? "error" : projectsPending ? "loading" : "success");
  if (projectsFailed || ["loading", "unavailable"].includes(selectionState)) return <div className="p-4 md:p-8"><ProjectAccessNotice state={projectsFailed ? "error" : selectionState as "loading" | "unavailable"} retry={() => void retryProjects()} /></div>;
  const activeProject = projects?.find(p => p.id === (mode === "pdf" ? pdfProjectId : csvProjectId));
  return (
    <div className="p-4 md:p-8 space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-import-title">Import Activity Data</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Upload CSV or Excel spreadsheets, or scan PDFs — emission data is extracted automatically from documents
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadTemplate} data-testid="button-download-template">
          <Download className="h-4 w-4 mr-1" /> CSV Template
        </Button>
      </div>

      {!canWrite && (
        <div className="flex items-center gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300">
          <Info className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">Viewers cannot import data. Contact your organization admin or editor to upload data.</p>
        </div>
      )}

      <Link href="/import/accounting" className="flex items-center gap-3 p-4 rounded-xl border hover:bg-muted/50 transition-colors" data-testid="link-accounting-import">
        <BookOpen className="h-5 w-5 text-primary shrink-0" />
        <div className="flex-1">
          <p className="text-sm font-medium">Have a QuickBooks or Xero export? Use the accounting import.</p>
          <p className="text-xs text-muted-foreground">Groups spend by account, suggests a Scope 3 category and spend factor for each, and explains why. A first Scope 3 estimate in minutes.</p>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
      </Link>

      {csvProjectId && <FeedsCard projectId={csvProjectId} />}

      {/* Mode selector */}
      <Tabs value={mode} onValueChange={(v) => setMode(v as "csv" | "pdf" | "telemetry")}>
        <TabsList data-testid="tabs-import-mode">
          <TabsTrigger value="csv" className="gap-1.5" data-testid="tab-csv">
            <FileSpreadsheet className="h-4 w-4" /> CSV / Excel
          </TabsTrigger>
          <TabsTrigger value="pdf" className="gap-1.5" data-testid="tab-pdf">
            <FileText className="h-4 w-4" /> PDF Document
            <Badge variant="secondary" className="text-[10px] px-1.5 ml-1">Auto</Badge>
          </TabsTrigger>
          <TabsTrigger value="telemetry" className="gap-1.5" data-testid="tab-telemetry">
            <Radio className="h-4 w-4" /> Telemetry Feed
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {mode === "telemetry" && <TelemetryImportTab />}

      {/* Progress steps */}
      {mode !== "telemetry" && (
      <div className="flex items-center justify-between gap-2">
        {activeSteps.map((s, i) => {
          const isActive = (mode === "csv" ? csvStep : pdfStep) === s.key;
          const isCompleted = i < activeStepIndex;
          return (
            <div key={s.key} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1.5">
                <div className={`h-9 w-9 rounded-full flex items-center justify-center text-sm font-semibold border-2 transition-colors ${
                  isCompleted ? "bg-primary border-primary text-primary-foreground"
                  : isActive ? "border-primary text-primary bg-primary/10"
                  : "border-muted-foreground/30 text-muted-foreground"
                }`} data-testid={`badge-step-${s.key}`}>
                  {isCompleted ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                </div>
                <span className={`text-xs font-medium ${isActive ? "text-primary" : isCompleted ? "text-foreground" : "text-muted-foreground"}`}>
                  {s.label}
                </span>
              </div>
              {i < activeSteps.length - 1 && (
                <div className={`flex-1 h-0.5 mx-3 mt-[-1rem] ${i < activeStepIndex ? "bg-primary" : "bg-muted-foreground/20"}`} />
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* ═══════════════ CSV FLOW ═══════════════ */}
      {activeProject && mode !== "telemetry" && <InventoryProjectNav project={activeProject} />}
      {interruptedProjectId && (importMutation.isError || pdfImportMutation.isError) && <Card><CardContent className="space-y-2 p-4" role="alert">
        <h2 className="font-medium">Import interrupted</h2><p className="text-sm text-muted-foreground">Earlier batches may already have been saved. Review this project's entries before retrying to avoid duplicates. Your source file remains available in this session.</p>
        <Link href={workflowLinks(interruptedProjectId).review}><Button variant="outline">Review saved results before retrying</Button></Link>
      </CardContent></Card>}
      {mode === "csv" && (
        <>
          {csvStep === "upload" && (
            <Card>
              <CardHeader><CardTitle className="text-base">Select Project & Upload Spreadsheet</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-1.5">Target Project</label>
                  <Select value={csvProjectId} onValueChange={setCsvProjectId}>
                    <SelectTrigger data-testid="select-import-project">
                      <SelectValue placeholder="Select a project..." />
                    </SelectTrigger>
                    <SelectContent>
                      {projects?.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div
                  className={`border-2 border-dashed rounded-lg p-16 text-center transition-colors ${canWrite ? "cursor-pointer hover:border-primary/50 hover:bg-muted/30 border-muted-foreground/25" : "border-muted-foreground/15 opacity-50 cursor-not-allowed"}`}
                  onDragOver={(e) => { if (canWrite) e.preventDefault(); }}
                  onDrop={canWrite ? handleCSVDrop : undefined}
                  onClick={() => { if (canWrite) document.getElementById("csv-upload")?.click(); }}
                  data-testid="dropzone-csv"
                >
                  <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                    <FileSpreadsheet className="h-6 w-6 text-primary" />
                  </div>
                  <p className="text-sm font-medium">{canWrite ? "Drop your CSV or Excel file here or click to browse" : "Upload not available for viewers"}</p>
                  <p className="text-xs text-muted-foreground mt-1.5">Supports .csv and Excel (.xlsx, .xls) files with headers · Max 500 rows recommended</p>
                  {canWrite && <input id="csv-upload" type="file" accept=".csv,.txt,.xlsx,.xls" className="hidden" onChange={handleCSVFileInput} data-testid="input-csv-file" />}
                </div>
                {!csvProjectId && (
                  <p className="text-xs text-yellow-600 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Select a project first
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {csvStep === "map" && (() => {
            const requiredFields = COLUMN_MAPPINGS.filter(f => f.required);
            const optionalFields = COLUMN_MAPPINGS.filter(f => !f.required);
            const confirmedFields = requiredFields.filter(f => !!columnMapping[f.key]);
            const missingFields = requiredFields.filter(f => !columnMapping[f.key]);
            const allRequiredMet = missingFields.every(f =>
              !!columnMapping[f.key] || !!defaultMappings[f.key]
            );
            return (
              <div className="space-y-4">
                {/* File banner */}
                <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted/30 text-sm">
                  <FileSpreadsheet className="h-4 w-4 text-primary shrink-0" />
                  <span className="font-medium truncate">{fileName}</span>
                  <span className="text-muted-foreground shrink-0">{csvRows.length} rows · {csvHeaders.length} columns</span>
                  {missingFields.length === 0 && (
                    <Badge className="ml-auto bg-green-600 text-white shrink-0">All required detected</Badge>
                  )}
                  {missingFields.length > 0 && (
                    <Badge variant="outline" className="ml-auto border-amber-500 text-amber-600 shrink-0">{missingFields.length} question{missingFields.length > 1 ? "s" : ""} left</Badge>
                  )}
                </div>

                {/* Confirmed auto-detections */}
                {confirmedFields.length > 0 && (
                  <Card>
                    <CardHeader className="py-3 pb-2">
                      <CardTitle className="text-sm flex items-center gap-2 text-green-700 dark:text-green-400">
                        <CheckCircle2 className="h-4 w-4" /> Detected automatically
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-3 space-y-2">
                      {confirmedFields.map(field => (
                        <div key={field.key} className="flex items-center gap-3 text-sm">
                          <span className="font-medium w-36 shrink-0">{field.label}</span>
                          <span className="text-muted-foreground flex items-center gap-1.5 flex-1">
                            <Tag className="h-3 w-3 shrink-0" />
                            <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">{columnMapping[field.key]}</span>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs h-6 px-2 shrink-0"
                            onClick={() => setColumnMapping(p => ({ ...p, [field.key]: "" }))}
                            data-testid={`button-clear-map-${field.key}`}
                          >
                            Change
                          </Button>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {/* Questions for unmapped required fields */}
                {missingFields.length > 0 && (
                  <Card className="border-amber-200 dark:border-amber-800">
                    <CardHeader className="py-3 pb-2">
                      <CardTitle className="text-sm flex items-center gap-2 text-amber-700 dark:text-amber-400">
                        <Sparkles className="h-4 w-4" /> {missingFields.length === 1 ? "One quick question" : `${missingFields.length} quick questions`}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4 space-y-6">
                      {missingFields.map((field, qi) => (
                        <div key={field.key} className="space-y-2.5">
                          <div>
                            <p className="text-sm font-medium">{qi + 1}. {field.question}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{field.why}</p>
                          </div>
                          <div className={`grid gap-3 ${field.defaultOptions ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 max-w-xs"}`}>
                            <div>
                              <label className="text-xs text-muted-foreground block mb-1">Pick a column from your file</label>
                              <Select
                                value={columnMapping[field.key] || "_none_"}
                                onValueChange={v => setColumnMapping(p => ({ ...p, [field.key]: v === "_none_" ? "" : v }))}
                              >
                                <SelectTrigger data-testid={`select-map-${field.key}`}>
                                  <SelectValue placeholder="Not mapped" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="_none_">— No matching column —</SelectItem>
                                  {csvHeaders.filter(h => h.trim() !== "").map(h => (
                                    <SelectItem key={h} value={h}>{h}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            {field.defaultOptions && (
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">Or set the same value for all rows</label>
                                <Select
                                  value={defaultMappings[field.key] || "_none_"}
                                  onValueChange={v => setDefaultMappings(p => ({ ...p, [field.key]: v === "_none_" ? "" : v }))}
                                >
                                  <SelectTrigger data-testid={`select-default-${field.key}`}>
                                    <SelectValue placeholder="Choose a default…" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="_none_">— No default —</SelectItem>
                                    {field.defaultOptions.map(opt => (
                                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {/* Optional fields toggle */}
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowOptional(v => !v)}
                    data-testid="button-toggle-optional"
                  >
                    {showOptional ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    {showOptional ? "Hide optional columns" : "Map optional columns (CO2e totals, costs, notes…)"}
                  </Button>
                  {showOptional && (
                    <Card className="mt-2">
                      <CardContent className="pt-4 space-y-3">
                        {optionalFields.map(field => (
                          <div key={field.key} className="flex items-start gap-3">
                            <div className="min-w-[11rem]">
                              <p className="text-sm font-medium">{field.label}</p>
                              <p className="text-xs text-muted-foreground leading-snug">{field.why}</p>
                            </div>
                            <Select
                              value={columnMapping[field.key] || "_none_"}
                              onValueChange={v => setColumnMapping(p => ({ ...p, [field.key]: v === "_none_" ? "" : v }))}
                            >
                              <SelectTrigger className="flex-1" data-testid={`select-map-${field.key}`}>
                                <SelectValue placeholder="Not mapped" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="_none_">— Not mapped —</SelectItem>
                                {csvHeaders.filter(h => h.trim() !== "").map(h => (
                                  <SelectItem key={h} value={h}>{h}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}
                </div>

                {/* File preview */}
                <Card>
                  <CardHeader className="py-2 pb-0">
                    <CardTitle className="text-xs text-muted-foreground font-normal">Preview (first 3 rows of your file)</CardTitle>
                  </CardHeader>
                  <CardContent className="pb-3">
                    <div className="border rounded overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead><tr className="border-b bg-muted/50">
                          <th className="p-2 text-left font-medium text-muted-foreground">#</th>
                          {csvHeaders.slice(0, 7).map(h => <th key={h} className="p-2 text-left font-medium max-w-[120px] truncate">{h}</th>)}
                        </tr></thead>
                        <tbody>
                          {csvRows.slice(0, 3).map((row, i) => (
                            <tr key={i} className="border-b last:border-0">
                              <td className="p-2 text-muted-foreground">{i + 2}</td>
                              {csvHeaders.slice(0, 7).map(h => <td key={h} className="p-2 max-w-[120px] truncate">{row[h]}</td>)}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {csvRows.length > 3 && <div className="p-2 text-xs text-muted-foreground text-center bg-muted/20">… and {csvRows.length - 3} more rows</div>}
                    </div>
                  </CardContent>
                </Card>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setCsvStep("upload")} data-testid="button-back-to-upload">
                    <ArrowLeft className="h-4 w-4 mr-1" /> Back
                  </Button>
                  <Button onClick={handleValidate} disabled={!allRequiredMet} data-testid="button-validate-mapping">
                    Continue to validation <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                  {!allRequiredMet && (
                    <span className="text-xs text-amber-600 self-center">Answer the questions above to continue</span>
                  )}
                </div>
              </div>
            );
          })()}

          {csvStep === "validate" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  Review before import
                  {flaggedRows.length > 0 && !reviewComplete
                    ? <Badge variant="outline" className="text-xs">{flaggedRows.length} to check</Badge>
                    : <Badge className="text-xs bg-green-600">Ready</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {flaggedRows.length > 0 && !reviewComplete && currentFlag ? (
                  (() => {
                    const f = rowFields(currentFlag.row);
                    return (
                      <div className="space-y-4" data-testid="csv-review-card">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-medium">Item {reviewIndex + 1} of {flaggedRows.length}</span>
                            <span className="text-muted-foreground">{willImportCount} of {csvRows.length} will import</span>
                          </div>
                          <Progress value={(reviewIndex / flaggedRows.length) * 100} />
                        </div>

                        <div className="relative mx-auto w-full max-w-md" style={{ minHeight: 240 }}>
                          <AnimatePresence mode="wait">
                            <motion.div
                              key={currentFlag.row}
                              style={{ x: dragX }}
                              drag="x"
                              dragConstraints={{ left: 0, right: 0 }}
                              dragElastic={0.5}
                              onDragEnd={(_, info) => {
                                if (currentFlag.blocking) {
                                  if (Math.abs(info.offset.x) > 120) skipCurrentRow();
                                } else if (info.offset.x > 120) keepCurrentRow();
                                else if (info.offset.x < -120) skipCurrentRow();
                              }}
                              initial={{ opacity: 0, scale: 0.96, y: 10 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
                              className="relative cursor-grab touch-none rounded-xl border bg-card p-5 shadow-sm active:cursor-grabbing"
                            >
                              {!currentFlag.blocking && (
                                <motion.div style={{ opacity: keepGlow }} className="pointer-events-none absolute right-3 top-3 rounded-md border-2 border-green-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-green-600">Keep</motion.div>
                              )}
                              <motion.div style={{ opacity: skipGlow }} className="pointer-events-none absolute left-3 top-3 rounded-md border-2 border-red-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-red-500">Skip</motion.div>

                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-muted-foreground">Row {currentFlag.row}</span>
                                {currentFlag.blocking
                                  ? <Badge variant="destructive" className="text-xs">Can’t import yet</Badge>
                                  : <Badge variant="outline" className="text-xs border-amber-500 text-amber-600">Worth a look</Badge>}
                              </div>
                              <h3 className="mt-2 break-words text-lg font-semibold">{f?.description}</h3>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {f?.scope && <Badge variant="secondary" className="text-xs">Scope {f.scope}</Badge>}
                                {f?.category && <Badge variant="secondary" className="text-xs">{allScopeCategoryLabels[f.category] || f.category}</Badge>}
                                {f?.quantity && f?.unit && <Badge variant="secondary" className="text-xs">{f.quantity} {f.unit}</Badge>}
                                {f?.total && <Badge variant="secondary" className="text-xs">{f.total} kgCO2e</Badge>}
                              </div>
                              {f?.usEquivalent && <p className="mt-1 text-xs text-muted-foreground">US equivalent: {f.usEquivalent} · source unit saved unchanged</p>}
                              <ul className="mt-3 space-y-1.5">
                                {currentFlag.issues.map((iss, i) => (
                                  <li key={i} className="flex items-start gap-2 text-sm">
                                    {iss.severity === "error"
                                      ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                                      : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
                                    <span>{iss.message}</span>
                                  </li>
                                ))}
                              </ul>
                              {currentFlag.blocking && <p className="mt-3 text-xs text-muted-foreground">This row can’t import until it’s fixed in your file. Skip it for now, or go back and re-check your column mapping.</p>}
                            </motion.div>
                          </AnimatePresence>
                        </div>

                        {currentFlag.blocking ? (
                          <div className="flex items-center justify-center gap-2">
                            <Button variant="outline" onClick={reviewBack} disabled={reviewIndex === 0}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>
                            <Button onClick={skipCurrentRow} data-testid="button-review-skip">Skip this row <ArrowRight className="h-4 w-4 ml-1" /></Button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-3">
                            <Button variant="outline" size="lg" onClick={skipCurrentRow} data-testid="button-review-skip"><X className="h-4 w-4 mr-1 text-red-500" /> Skip</Button>
                            <Button size="lg" onClick={keepCurrentRow} data-testid="button-review-keep"><Check className="h-4 w-4 mr-1" /> Keep</Button>
                          </div>
                        )}
                        <p className="text-center text-xs text-muted-foreground">
                          Swipe the card, tap a button, or use ← and →.
                          {reviewIndex > 0 && <> · <button type="button" className="underline underline-offset-2" onClick={reviewBack}>Back one</button></>}
                        </p>
                      </div>
                    );
                  })()
                ) : (
                  <div className="space-y-4 py-4 text-center" data-testid="csv-review-ready">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
                      <CheckCircle className="h-7 w-7 text-green-600" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-lg font-semibold">Ready to import</h3>
                      <p className="text-sm text-muted-foreground">
                        <span className="font-medium text-foreground">{willImportCount}</span> of {csvRows.length} rows will be added{csvProjectName ? <> to <span className="font-medium text-foreground">{csvProjectName}</span></> : ""}.
                        {blockedRowNums.size > 0 && <> {blockedRowNums.size} can’t import (missing required fields).</>}
                        {skippedByUser > 0 && <> {skippedByUser} skipped by you.</>}
                      </p>
                      {flaggedRows.length === 0 && <p className="text-xs text-muted-foreground">Every row looks clean — nothing to check.</p>}
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button variant="outline" onClick={() => setCsvStep("map")}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>
                      {flaggedRows.length > 0 && <Button variant="ghost" onClick={() => { dragX.set(0); setReviewIndex(0); }}>Review again</Button>}
                      <Button onClick={handleCSVImport} disabled={importMutation.isPending || !canWrite || willImportCount === 0} data-testid="button-confirm-import">
                        {importMutation.isPending
                          ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{importProgress ? `Importing ${importProgress.done} / ${importProgress.total}…` : "Importing…"}</>
                          : `Import ${willImportCount} rows`}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {csvStep === "complete" && importResults && (
            <Card>
              <CardContent className="py-12 text-center space-y-4">
                <div className="h-16 w-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center mx-auto">
                  <CheckCircle className="h-8 w-8 text-green-600" />
                </div>
                <h2 className="text-xl font-bold">Import Complete</h2>
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{importResults.imported}</span> entries imported successfully
                  {importResults.errors > 0 && <span className="text-red-500"> · {importResults.errors} failed</span>}
                </p>
                <p className="text-sm text-muted-foreground">Next, inspect the saved factors, calculations and evidence. Import success does not mean the inventory is complete or verified.</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <Button variant="outline" onClick={() => { setCsvStep("upload"); setImportResults(null); }}>Import another file</Button>
                  <Link href={workflowLinks(importResults.projectId).review}><Button data-testid="review-csv-results">Review saved results</Button></Link>
                  <Link href={workflowLinks(importResults.projectId).project}><Button variant="outline">Back to inventory workspace</Button></Link>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* ═══════════════ PDF FLOW ═══════════════ */}
      {mode === "pdf" && (
        <>
          {pdfStep === "upload" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="h-5 w-5" /> Upload PDF Document
                  <Badge variant="secondary" className="text-xs">Automatic</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-lg border bg-muted/30 p-3 flex gap-2 text-sm text-muted-foreground">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
                  <span>Works best with <strong className="text-foreground">utility bills, fuel receipts, expense reports, freight invoices, and energy statements</strong>. The PDF must contain selectable text (not a scanned image).</span>
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1.5">Target Project</label>
                  <Select value={pdfProjectId} onValueChange={setPdfProjectId}>
                    <SelectTrigger data-testid="select-pdf-project">
                      <SelectValue placeholder="Select a project..." />
                    </SelectTrigger>
                    <SelectContent>
                      {projects?.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div
                  className={`border-2 border-dashed rounded-lg p-16 text-center transition-colors ${(pdfProjectId && canWrite) ? "cursor-pointer hover:border-primary/50 hover:bg-muted/30 border-muted-foreground/25" : "border-muted-foreground/15 opacity-50 cursor-not-allowed"}`}
                  onDragOver={(e) => { if (pdfProjectId && canWrite) e.preventDefault(); }}
                  onDrop={(e) => { if (pdfProjectId && canWrite) handlePDFDrop(e); }}
                  onClick={() => { if (pdfProjectId && canWrite) document.getElementById("pdf-upload")?.click(); }}
                  data-testid="dropzone-pdf"
                >
                  <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                    <FileText className="h-6 w-6 text-primary" />
                  </div>
                  <p className="text-sm font-medium">{canWrite ? "Drop your PDF here or click to browse" : "Upload not available for viewers"}</p>
                  <p className="text-xs text-muted-foreground mt-1.5">PDF documents up to 20MB · Text-based PDFs only</p>
                  {canWrite && <input id="pdf-upload" type="file" accept=".pdf,application/pdf" className="hidden" onChange={handlePDFFileInput} data-testid="input-pdf-file" />}
                </div>
                {!pdfProjectId && (
                  <p className="text-xs text-yellow-600 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Select a project before uploading
                  </p>
                )}
                {pdfError && (
                  <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 flex gap-2 text-sm text-destructive" data-testid="text-pdf-error">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium">Analysis failed</p>
                      <p className="text-xs mt-0.5 text-destructive/80">{pdfError}</p>
                      <p className="text-xs mt-1 text-muted-foreground">Select a different file or adjust your document and try again.</p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {pdfStep === "analyzing" && (
            <Card>
              <CardContent className="py-16 text-center space-y-4">
                <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
                  <Loader2 className="h-8 w-8 text-primary animate-spin" />
                </div>
                <h2 className="text-lg font-semibold">Analyzing PDF…</h2>
                <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                  Headwaters is reading <span className="font-medium text-foreground">{pdfFileName}</span> and identifying emission-relevant activity data. This usually takes 5–15 seconds.
                </p>
              </CardContent>
            </Card>
          )}

          {pdfStep === "confirm" && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    Review Extracted Data
                    <Badge variant="secondary" className="text-xs">{visibleEntries.length} entries found</Badge>
                    {removedRows.size > 0 && <Badge variant="outline" className="text-xs">{removedRows.size} removed</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Review each entry below. Edit any field, remove entries you don't want, then click <strong>Confirm & Import</strong>.
                  </p>

                  {textPreview && (
                    <details className="text-xs border rounded-md">
                      <summary className="px-3 py-2 cursor-pointer text-muted-foreground hover:text-foreground">
                        Show text extracted from PDF
                      </summary>
                      <pre className="px-3 pb-3 whitespace-pre-wrap text-muted-foreground font-mono">{textPreview}…</pre>
                    </details>
                  )}
                </CardContent>
              </Card>

              {pdfEntries.map((entry, i) => {
                if (removedRows.has(i)) return null;
                const isEditing = editingRow === i;
                return (
                  <Card key={i} className={`border-l-4 ${entry.confidence === "high" ? "border-l-green-500" : entry.confidence === "medium" ? "border-l-yellow-500" : "border-l-red-400"}`} data-testid={`card-pdf-entry-${i}`}>
                    <CardContent className="pt-4 space-y-3">
                      {/* Header row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-muted-foreground font-mono">#{i + 1}</span>
                          {confidenceBadge(entry.confidence)}
                          <Badge variant="outline" className="text-xs">Scope {entry.scope}</Badge>
                          <Badge variant="outline" className="text-xs">{allScopeCategoryLabels[entry.scopeCategory] ?? entry.scopeCategory}</Badge>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditingRow(isEditing ? null : i)} data-testid={`button-edit-entry-${i}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => setRemovedRows(prev => new Set(Array.from(prev).concat(i)))} data-testid={`button-remove-entry-${i}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      {!isEditing ? (
                        /* Read-only view */
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-sm">
                          <div className="col-span-2 md:col-span-4">
                            <span className="text-xs text-muted-foreground uppercase tracking-wide">Description</span>
                            <p className="font-medium">{entry.description}</p>
                          </div>
                          <div>
                            <span className="text-xs text-muted-foreground uppercase tracking-wide">Activity</span>
                            <p className="font-mono">{entry.activityData.toLocaleString()} {entry.activityUnit}</p>
                            <ActivityConversion quantity={entry.activityData} unit={entry.activityUnit} factorUnit={entry.assignedFactor?.unit || entry.customFactorUnit} />
                            {entry.notes?.includes("Source quantity:") && <p className="text-xs text-muted-foreground">{entry.notes}</p>}
                          </div>
                          <div>
                            <span className="text-xs text-muted-foreground uppercase tracking-wide">Data Quality</span>
                            <p className="capitalize">{entry.dataQuality}</p>
                          </div>
                          {entry.totalCo2e != null && (
                            <div>
                              <span className="text-xs text-muted-foreground uppercase tracking-wide">CO₂e</span>
                              <p className="font-mono">{entry.totalCo2e.toLocaleString()} kg</p>
                            </div>
                          )}
                          {entry.evidenceReference && (
                            <div>
                              <span className="text-xs text-muted-foreground uppercase tracking-wide">Reference</span>
                              <p className="text-muted-foreground">{entry.evidenceReference}</p>
                            </div>
                          )}
                          {entry.extractedFrom && (
                            <div className="col-span-2 md:col-span-4">
                              <span className="text-xs text-muted-foreground uppercase tracking-wide">Extracted from</span>
                              <p className="text-xs text-muted-foreground italic">"{entry.extractedFrom}"</p>
                            </div>
                          )}
                          <div className="col-span-2 md:col-span-4 pt-1 border-t flex items-center justify-between gap-2">
                            {entry.assignedFactor ? (
                              <div className="flex items-center gap-2 flex-wrap flex-1">
                                <Tag className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                                <span className="text-xs font-medium text-foreground">{entry.assignedFactor.activityType}</span>
                                <span className="text-xs text-muted-foreground">{entry.assignedFactor.co2eFactor} {entry.assignedFactor.unit}</span>
                                <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">{entry.assignedFactor.source} {entry.assignedFactor.sourceYear}</Badge>
                              </div>
                            ) : (
                              <span className="text-xs text-amber-600 dark:text-amber-400">No emission factor assigned — CO₂e will not be calculated on import</span>
                            )}
                            <Button
                              size="sm"
                              variant={entry.assignedFactor ? "outline" : "default"}
                              className="h-7 text-xs shrink-0"
                              onClick={() => setFactorDialogIdx(i)}
                              data-testid={`button-assign-factor-${i}`}
                            >
                              <Tag className="h-3 w-3 mr-1" />
                              {entry.assignedFactor ? "Change factor" : "Assign factor"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        /* Editable view */
                        <div className="space-y-3">
                          <div>
                            <label className="text-xs text-muted-foreground uppercase tracking-wide">Description *</label>
                            <Input value={entry.description} onChange={e => updateEntry(i, "description", e.target.value)} className="mt-1" data-testid={`input-desc-${i}`} />
                          </div>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Scope *</label>
                              <Select value={String(entry.scope)} onValueChange={v => updateEntry(i, "scope", Number(v))}>
                                <SelectTrigger className="mt-1" data-testid={`select-scope-${i}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="1">Scope 1</SelectItem>
                                  <SelectItem value="2">Scope 2</SelectItem>
                                  <SelectItem value="3">Scope 3</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-2">
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Category *</label>
                              <Select value={entry.scopeCategory} onValueChange={v => updateEntry(i, "scopeCategory", v)}>
                                <SelectTrigger className="mt-1" data-testid={`select-category-${i}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {[1, 2, 3].map(scope =>
                                    scopeCategories[scope as 1|2|3].map(cat => (
                                      <SelectItem key={cat.key} value={cat.key}>S{scope}: {cat.label}</SelectItem>
                                    ))
                                  )}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Activity Data *</label>
                              <Input type="number" value={entry.activityData} onChange={e => updateEntry(i, "activityData", parseFloat(e.target.value) || 0)} className="mt-1" data-testid={`input-activity-${i}`} />
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Unit *</label>
                              <Input value={entry.activityUnit} onChange={e => updateEntry(i, "activityUnit", e.target.value)} className="mt-1" placeholder={isUSCountry(pdfCountry) ? "US gallons, lb, miles, kWh" : "Unit on source document"} data-testid={`input-unit-${i}`} />
                              <p className="text-xs text-muted-foreground">Edit quantity and unit together. Inline custom factors are per the displayed unit. Published library factors keep their original unit and are converted during calculation.</p>
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Data Quality</label>
                              <Select value={entry.dataQuality} onValueChange={v => updateEntry(i, "dataQuality", v as any)}>
                                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="measured">Measured</SelectItem>
                                  <SelectItem value="calculated">Calculated</SelectItem>
                                  <SelectItem value="estimated">Estimated</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">CO₂e (kg, optional)</label>
                              <Input type="number" value={entry.totalCo2e ?? ""} onChange={e => updateEntry(i, "totalCo2e", e.target.value ? parseFloat(e.target.value) : undefined)} placeholder="Leave blank to calculate later" className="mt-1" />
                            </div>
                            <div className="col-span-2 md:col-span-3">
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Emission Factor</label>
                              {entry.assignedFactor ? (
                                <div className="mt-1 flex items-center gap-2 p-2 rounded-md border bg-muted/40">
                                  <Tag className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium truncate">{entry.assignedFactor.activityType}</p>
                                    <p className="text-xs text-muted-foreground">{entry.assignedFactor.co2eFactor} {entry.assignedFactor.unit} · {entry.assignedFactor.source} {entry.assignedFactor.sourceYear}</p>
                                  </div>
                                  <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setFactorDialogIdx(i)}>Change</Button>
                                  <Button size="sm" variant="ghost" className="h-6 text-xs text-destructive" onClick={() => { updateEntry(i, "emissionFactorId", undefined); updateEntry(i, "assignedFactor", undefined); }}>Remove</Button>
                                </div>
                              ) : (
                                <Button size="sm" variant="outline" className="mt-1 w-full h-8 text-xs" onClick={() => setFactorDialogIdx(i)} data-testid={`button-assign-factor-edit-${i}`}>
                                  <Tag className="h-3 w-3 mr-1.5" /> Search &amp; assign emission factor
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Evidence Reference</label>
                              <Input value={entry.evidenceReference ?? ""} onChange={e => updateEntry(i, "evidenceReference", e.target.value || undefined)} placeholder="Invoice #, bill date, etc." className="mt-1" data-testid={`input-evidence-${i}`} />
                            </div>
                            <div>
                              <label className="text-xs text-muted-foreground uppercase tracking-wide">Notes</label>
                              <Textarea value={entry.notes ?? ""} onChange={e => updateEntry(i, "notes", e.target.value || undefined)} rows={2} className="mt-1 resize-none" />
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => setEditingRow(null)} data-testid={`button-done-edit-${i}`}>
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Done editing
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}

              <div className="flex gap-3 flex-wrap">
                <Button variant="outline" onClick={() => { setPdfStep("upload"); setPdfEntries([]); setRemovedRows(new Set()); }} data-testid="button-pdf-back">
                  <ArrowLeft className="h-4 w-4 mr-1" /> Upload different PDF
                </Button>
                <Button
                  onClick={handlePDFImport}
                  disabled={pdfImportMutation.isPending || visibleEntries.length === 0 || !canWrite}
                  data-testid="button-pdf-confirm-import"
                >
                  {pdfImportMutation.isPending
                    ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{importProgress ? `Importing ${importProgress.done} / ${importProgress.total}…` : "Importing…"}</>
                    : <><CheckCircle2 className="h-4 w-4 mr-2" />Confirm & Import {visibleEntries.length} {visibleEntries.length === 1 ? "entry" : "entries"}</>}
                </Button>
              </div>
            </div>
          )}

          {pdfStep === "complete" && pdfResults && (
            <Card>
              <CardContent className="py-12 text-center space-y-4">
                <div className="h-16 w-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center mx-auto">
                  <CheckCircle className="h-8 w-8 text-green-600" />
                </div>
                <h2 className="text-xl font-bold">Import Complete</h2>
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{pdfResults.imported}</span> entries imported from <span className="font-medium text-foreground">{pdfFileName}</span>
                  {pdfResults.errors > 0 && <span className="text-red-500"> · {pdfResults.errors} failed</span>}
                </p>
                <div className="flex gap-2 justify-center flex-wrap">
                  <Button variant="outline" onClick={() => { setPdfStep("upload"); setPdfResults(null); setPdfEntries([]); }}>Analyze another PDF</Button>
                  <Link href={workflowLinks(pdfResults.projectId).review}><Button data-testid="review-pdf-results">Review saved results</Button></Link>
                  <Link href={workflowLinks(pdfResults.projectId).project}><Button variant="outline" data-testid="button-pdf-return-to-project">Back to inventory workspace</Button></Link>
                  {returnTo === "guided" && <Link href={workflowLinks(pdfResults.projectId).walkthrough}><Button variant="ghost">Continue in the walkthrough</Button></Link>}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {factorDialogIdx !== null && pdfEntries[factorDialogIdx] && (
        <FactorSearchDialog
          open={factorDialogIdx !== null}
          onOpenChange={(open) => { if (!open) setFactorDialogIdx(null); }}
          initialScope={pdfEntries[factorDialogIdx]?.scope}
          initialScopeCategory={pdfEntries[factorDialogIdx]?.scopeCategory}
          initialUnit={pdfEntries[factorDialogIdx]?.activityUnit}
          onSelect={(factor) => {
            const idx = factorDialogIdx;
            setPdfEntries(prev => prev.map((e, i) =>
              i === idx ? { ...e, emissionFactorId: factor.id, assignedFactor: factor, customEmissionFactor: undefined, customFactorSource: undefined } : e
            ));
            setFactorDialogIdx(null);
          }}
        />
      )}
    </div>
  );
}
