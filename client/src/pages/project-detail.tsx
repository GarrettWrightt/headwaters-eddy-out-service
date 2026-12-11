import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FactorSearchDialog } from "@/components/factor-search-dialog";
import { ProjectLocationEditor } from "@/components/project-location-editor";
import { bestFactorForLocation, rankFactorForLocation, type ProjectLocation } from "@shared/locations";
import { useReportDone } from "@/components/onboarding-checklist";
import {
  ArrowLeft,
  Plus,
  Flame,
  Tag,
  Zap,
  Link2,
  Download,
  Trash2,
  FileText,
  FileBarChart,
  ShieldCheck,
  Info,
  ChevronDown,
  ChevronUp,
  Sparkles,
  FileSpreadsheet,
  PencilLine,
  ChevronRight,
  MapPin,
  BookOpen,
  CheckCircle2,
  Car,
  Droplets,
  Wind,
  Waves,
  ShieldAlert,
  AlertTriangle,
  XCircle,
  Truck,
  GitCompareArrows,
  ListChecks,
  LayoutTemplate,
  Fuel,
  ClipboardList,
  TrendingDown,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { QuickQuestions } from "@/components/quick-questions";
import TelemetryReadingsPanel from "@/components/telemetry-readings-panel";
import InventoryBoundaryPanel from "@/components/inventory-boundary-panel";
import { DataQualityCard } from "@/components/data-quality-card";
import { ShareDialog } from "@/components/share-dialog";
import { TemplatesDialog } from "@/components/templates-dialog";
import { UpgradeCard } from "@/components/upgrade-card";
import { AssuranceCard } from "@/components/assurance-card";
import { BenchmarkCard } from "@/components/benchmark-card";
import { FactorRecommendationPanel } from "@/components/factor-recommendation-panel";
import { SignoffPanel } from "@/components/signoff-panel";
import { scopeCategories, dataQualityOptions } from "@shared/schema";
import { boundaryStatuses, effectiveBoundary } from "@shared/inventory-boundary";
import type { Client, Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import {
  DOUBLE_CHECK_STATUS_LABELS,
  type ProjectVerificationReport,
  type EntryVerificationResult,
  type EntryDoubleCheckStatus,
  type CheckStatus,
} from "@shared/verification";
import { SCOPE3_CATEGORIES as BASE_SCOPE3_CATEGORIES, BASELINE_RECOMMENDED } from "@/lib/scope3-categories";
import { scope3ForCountry } from "@/lib/activity-guidance";
import type { LucideIcon } from "lucide-react";
import { preferredActivityUnit, isUSCountry, activityUnitsCompatible } from "@shared/activity-units";
import { ActivityConversion } from "@/components/activity-input-guidance";
import { AppliedFactorDetails } from "@/components/applied-factor-details";
import { resolveAppliedFactor, type FactorRequestState } from "@shared/applied-factor";
import { InventoryWorkspace, InventoryStepper, ProjectAccessNotice } from "@/components/inventory-workspace";
import { NextStepBanner } from "@/components/next-step-banner";

interface ScopeShortcut {
  key: string;
  Icon: LucideIcon;
  label: string;
  hint: string;
  category: string;
  defaultUnit: string;
}

const SCOPE1_SHORTCUTS: ScopeShortcut[] = [
  { key: "natural_gas", Icon: Flame, label: "Natural Gas", hint: "Boilers, furnaces, heating", category: "stationary_combustion", defaultUnit: "kWh of gas consumed" },
  { key: "diesel_fuel", Icon: Droplets, label: "Diesel / Fuel Oil", hint: "Generators, oil boilers", category: "stationary_combustion", defaultUnit: "litres of diesel" },
  { key: "company_vehicles", Icon: Car, label: "Company Vehicles", hint: "Fleet cars, vans, trucks", category: "mobile_combustion", defaultUnit: "km driven" },
  { key: "refrigerants", Icon: Wind, label: "Refrigerants / A/C", hint: "Refrigerant leaks, top-ups", category: "fugitive_emissions", defaultUnit: "kg of refrigerant" },
];

const SCOPE2_SHORTCUTS: ScopeShortcut[] = [
  { key: "electricity", Icon: Zap, label: "Purchased Electricity", hint: "Grid electricity consumption", category: "purchased_electricity", defaultUnit: "kWh consumed" },
  { key: "district_heat", Icon: Waves, label: "District Heat / Steam", hint: "Purchased heat, steam, cooling", category: "purchased_heat_steam", defaultUnit: "kWh of heat" },
];

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { canWrite, isAdmin } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const openedCollectLink = useRef("");
  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [entryMethod, setEntryMethod] = useState<"guided" | "manual" | "scope3" | null>(null);
  const [scope3CategoryKey, setScope3CategoryKey] = useState<string | null>(null);
  const [entryUnitValue, setEntryUnitValue] = useState("");
  const [entryDescription, setEntryDescription] = useState("");
  const [scope3FactorDialogOpen, setScope3FactorDialogOpen] = useState(false);
  const [selectedScope, setSelectedScope] = useState<number>(1);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedFactorCategory, setSelectedFactorCategory] = useState<string>("");
  const [selectedFactorSubcategory, setSelectedFactorSubcategory] = useState<string>("");
  const [selectedFactorId, setSelectedFactorId] = useState<string>("");
  const [entryMode, setEntryMode] = useState<"database" | "custom" | "direct">("database");
  const [factorEditEntryId, setFactorEditEntryId] = useState<string | null>(null);
  const [deleteEntryConfirm, setDeleteEntryConfirm] = useState<string | null>(null);
  const [doubleCheckEntryId, setDoubleCheckEntryId] = useState<string | null>(null);
  const [appliedFactorEntryId, setAppliedFactorEntryId] = useState<string | null>(null);
  const [activeScopeTab, setActiveScopeTab] = useState("scope1");
  const openedEntryLink = useRef("");
  const [activityEditEntry, setActivityEditEntry] = useState<EmissionEntry | null>(null);
  const [editQuantity, setEditQuantity] = useState("");
  const [editUnit, setEditUnit] = useState("");

  const { data: project, isLoading: loadingProject, isError: projectFailed, refetch: retryProject } = useQuery<Project>({
    queryKey: ["/api/projects", id],
  });
  const SCOPE3_CATEGORIES = useMemo(() => BASE_SCOPE3_CATEGORIES.map(category => scope3ForCountry(category, project?.country)), [project?.country]);

  const { data: clients } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const { data: entries, isLoading: loadingEntries, isError: entriesFailed, refetch: retryEntries } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/projects", id, "entries"],
  });

  const { data: factors, isFetching: loadingFactorDetails, isError: factorDetailsFailed } = useQuery<EmissionFactor[]>({
    queryKey: ["/api/emission-factors"],
  });
  const factorRequestState: FactorRequestState = loadingFactorDetails ? "loading" : factorDetailsFailed ? "error" : "success";
  useEffect(() => {
    const entryId = new URLSearchParams(search).get("entry");
    const key = `${id}:${entryId}`;
    if (!entryId) { openedEntryLink.current = ""; return; }
    if (openedEntryLink.current === key) return;
    const entry = entries?.find(e => e.id === entryId);
    if (entry) {
      openedEntryLink.current = key;
      setActiveScopeTab(`scope${entry.scope}`);
      setAppliedFactorEntryId(entry.id);
      navigate(`/projects/${id}`, { replace: true });
    }
  }, [id, entries, search]);
  useEffect(() => {
    const method = new URLSearchParams(search).get("collect");
    const key = `${id}:${search}`;
    if (!method) { openedCollectLink.current = ""; return; }
    if (!project || !canWrite || !["choose", "manual"].includes(method || "") || openedCollectLink.current === key) return;
    openedCollectLink.current = key;
    setEntryMethod(method === "manual" ? "manual" : null);
    setEntryDialogOpen(true);
    navigate(`/projects/${id}`, { replace: true });
  }, [id, search, project, canWrite]);

  // Rail: carry an in-progress inventory into the guided flow instead of the
  // project page. A brand-new one (no plan and no data yet) starts at the Data
  // Collector so the order is Plan → Boundary → Fill; one already under way
  // drops into the walkthrough. It fires once per project per browser session,
  // so "Back to project" and later visits still land here. It never fires once
  // the inventory is submitted or locked (then the project page is the review
  // hub), nor when a link signals intent to stay.
  useEffect(() => {
    if (!project || !canWrite) return;
    if (project.lockedAt || project.submittedAt) return;
    const params = new URLSearchParams(search);
    if (params.has("collect") || params.has("view") || params.has("entry")) return;
    if (entries === undefined) return; // wait until we know whether it's fresh
    const key = `headwaters.wt_landing.${id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch { /* private mode: skip the guard, still redirect once */ }
    const fresh = Object.keys(project.inventoryBoundary ?? {}).length === 0 && entries.length === 0;
    navigate(fresh ? `/data-planner?project=${id}` : `/projects/${id}/walkthrough`, { replace: true });
  }, [id, project, canWrite, search, entries]);

  const { data: verification } = useQuery<ProjectVerificationReport>({
    queryKey: ["/api/projects", id, "verification"],
  });

  const verificationByEntry = useMemo(() => {
    const map = new Map<string, EntryVerificationResult>();
    verification?.entries.forEach((r) => map.set(r.entryId, r));
    return map;
  }, [verification]);

  const client = clients?.find((c) => c.id === project?.clientId);

  const projectLocation = useMemo<ProjectLocation>(() => ({
    country: project?.country, stateProvince: project?.stateProvince, gridSubregion: project?.gridSubregion,
  }), [project?.country, project?.stateProvince, project?.gridSubregion]);

  // Retired library factors stay linked to old entries but are never offered for new ones.
  const scopeFactors = useMemo(() => {
    return factors?.filter((f) => f.scope === selectedScope && f.isActive !== false) || [];
  }, [factors, selectedScope]);

  const factorCategories = useMemo(() => {
    const cats = new Set<string>();
    scopeFactors.forEach((f) => { if (f.category) cats.add(f.category); });
    return Array.from(cats).sort();
  }, [scopeFactors]);

  const factorSubcategories = useMemo(() => {
    if (!selectedFactorCategory) return [];
    const subs = new Set<string>();
    scopeFactors
      .filter((f) => f.category === selectedFactorCategory)
      .forEach((f) => {
        if (f.subcategory) subs.add(f.subcategory);
      });
    return Array.from(subs).sort();
  }, [scopeFactors, selectedFactorCategory]);

  const filteredFactors = useMemo(() => {
    let result = scopeFactors;
    if (selectedFactorCategory) {
      result = result.filter((f) => f.category === selectedFactorCategory);
    }
    if (selectedFactorSubcategory) {
      result = result.filter((f) => f.subcategory === selectedFactorSubcategory);
    }
    // Best location match first (eGRID subregion / province, then country, then proxies).
    return [...result].sort((a, b) => rankFactorForLocation(b, projectLocation).score - rankFactorForLocation(a, projectLocation).score);
  }, [scopeFactors, selectedFactorCategory, selectedFactorSubcategory, projectLocation]);

  // When the category narrows to one clear location match (e.g. this project's grid region),
  // fill it in automatically. The user can still pick another factor.
  const locationPick = useMemo(() => {
    if (!selectedFactorCategory) return null;
    const pick = bestFactorForLocation(filteredFactors, projectLocation);
    return pick.auto && pick.factor ? { factor: pick.factor, label: pick.rank?.label || pick.factor.region } : null;
  }, [filteredFactors, projectLocation, selectedFactorCategory]);
  const [autoPickedFactorId, setAutoPickedFactorId] = useState<string>("");
  useEffect(() => {
    if (entryMode !== "database" || !locationPick) return;
    if (selectedFactorId && selectedFactorId !== autoPickedFactorId) return; // never override a manual choice
    if (selectedFactorId === locationPick.factor.id) return;
    setSelectedFactorId(locationPick.factor.id);
    setAutoPickedFactorId(locationPick.factor.id);
    if (!entryUnitValue) setEntryUnitValue(preferredActivityUnit(locationPick.factor.unit, project?.country));
  }, [locationPick?.factor.id, entryMode]);

  const selectedFactor = factors?.find((f) => f.id === selectedFactorId);
  const preferredUnit = (unit: string) => preferredActivityUnit(unit, project?.country);
  const suggestedUnit = (unit: string, category?: string) => isUSCountry(project?.country) && category === "stationary_combustion" && unit.toLowerCase().includes("gas") ? "US therms" : preferredUnit(unit);
  const updateActivityMutation = useMutation({
    mutationFn: async () => apiRequest("PATCH", `/api/emission-entries/${activityEditEntry!.id}`, { activityData: Number(editQuantity), activityUnit: editUnit }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "verification"] }); queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "data-quality"] });
      setActivityEditEntry(null);
      toast({ title: "Quantity updated", description: "The same factor was applied with a documented unit conversion." });
    },
    onError: (error: Error) => toast({ title: "Could not update quantity", description: error.message, variant: "destructive" }),
  });

  const createEntryMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await apiRequest("POST", "/api/emission-entries", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      setEntryDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "verification"] }); queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "data-quality"] });
      setEntryMethod(null);
      resetFactorSelection();
      toast({ title: "Emission entry added" });
      trackEvent("emission_entry_created", { project_id: id });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteEntryMutation = useMutation({
    mutationFn: async (entryId: string) => {
      await apiRequest("DELETE", `/api/emission-entries/${entryId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "verification"] }); queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "data-quality"] });
      toast({ title: "Entry deleted" });
    },
  });

  const updateFactorMutation = useMutation({
    mutationFn: async ({ entryId, emissionFactorId }: { entryId: string; emissionFactorId: string }) => {
      const res = await apiRequest("PATCH", `/api/emission-entries/${entryId}`, { emissionFactorId });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      setFactorEditEntryId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "verification"] }); queryClient.invalidateQueries({ queryKey: ["/api/projects", id, "data-quality"] });
      toast({ title: "Emission factor updated", description: "CO₂e has been recalculated." });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update factor", description: err.message, variant: "destructive" });
    },
  });

  const resetFactorSelection = () => {
    setSelectedFactorCategory("");
    setSelectedFactorSubcategory("");
    setSelectedFactorId("");
    setEntryMode("database");
    setScope3CategoryKey(null);
    setEntryUnitValue("");
    setEntryDescription("");
    setScope3FactorDialogOpen(false);
  };

  const getScope3CategoryLabel = (scopeCategory: string) => {
    const cat = SCOPE3_CATEGORIES.find((c) => c.scopeCategory === scopeCategory);
    return cat ? `Cat ${cat.number}: ${cat.shortTitle}` : scopeCategory;
  };

  const handleCreateEntry = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const activityData = parseFloat(fd.get("activityData") as string);
    const percentageSplit = fd.get("percentageSplit") ? parseFloat(fd.get("percentageSplit") as string) : undefined;
    const cost = fd.get("cost") ? parseFloat(fd.get("cost") as string) : undefined;
    if (entryMode === "database" && selectedFactor && !activityUnitsCompatible(String(fd.get("activityUnit")), selectedFactor.unit)) {
      toast({ title: "Incompatible units", description: "Choose a compatible factor or use its published activity unit. No entry was saved.", variant: "destructive" });
      return;
    }

    const payload: Record<string, unknown> = {
      projectId: id,
      scope: selectedScope,
      scopeCategory: selectedCategory,
      description: fd.get("description") as string,
      activityData: entryMode === "direct" ? 1 : activityData,
      activityUnit: entryMode === "direct" ? (fd.get("directCo2eUnit") as string || "kgCO2e") : fd.get("activityUnit") as string,
      percentageSplit: percentageSplit || undefined,
      splitNotes: fd.get("splitNotes") as string || undefined,
      cost: cost || undefined,
      costCurrency: fd.get("costCurrency") as string || "USD",
      dataQuality: fd.get("dataQuality") as string || "measured",
      verificationStatus: "unverified",
      evidenceReference: fd.get("evidenceReference") as string || undefined,
      notes: fd.get("notes") as string || undefined,
      uncertaintyPct: (fd.get("uncertaintyPct") as string || "").trim() || undefined,
    };

    if (entryMode === "database") {
      payload.emissionFactorId = selectedFactorId || undefined;
    } else if (entryMode === "custom") {
      payload.customEmissionFactor = parseFloat(fd.get("customFactor") as string);
      payload.customFactorSource = fd.get("customFactorSource") as string;
    } else if (entryMode === "direct") {
      payload.directCo2e = parseFloat(fd.get("directCo2e") as string);
      payload.directCo2eUnit = fd.get("directCo2eUnit") as string || "kgCO2e";
      payload.customFactorSource = fd.get("directSource") as string;
    }

    createEntryMutation.mutate(payload);
  };

  const { markReportDone: markReportGenerated } = useReportDone();

  const downloadReport = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/report`);
      if (!res.ok) throw new Error("Report download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.name || "report"}_ghg_report.csv`;
      a.click();
      URL.revokeObjectURL(url);
      markReportGenerated();
      toast({ title: "Report downloaded" });
      trackEvent("report_generated", { project_id: id, format: "csv" });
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
      markReportGenerated();
      toast({ title: "Report downloaded", description: "Open in Microsoft Word or Google Docs." });
      trackEvent("report_generated", { project_id: id, format: "docx" });
    } catch {
      toast({ title: "Error generating report", variant: "destructive" });
    }
  };

  const downloadAuditTrail = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/audit-report`);
      if (!res.ok) throw new Error("Audit trail download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project?.name || "audit"}_audit_trail.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Audit trail downloaded" });
    } catch {
      toast({ title: "Error downloading audit trail", variant: "destructive" });
    }
  };

  const formatEmissions = (kgVal: number) => {
    if (kgVal >= 1000000) return `${(kgVal / 1000).toFixed(1)}k kgCO2e`;
    if (kgVal >= 1000) return `${(kgVal / 1000).toFixed(2)}k kgCO2e`;
    return `${kgVal.toFixed(2)} kgCO2e`;
  };

  const scope1Entries = entries?.filter((e) => e.scope === 1) || [];
  const scope2Entries = entries?.filter((e) => e.scope === 2) || [];
  const scope3Entries = entries?.filter((e) => e.scope === 3) || [];
  const totalCo2e = entries?.reduce((sum, e) => sum + (e.totalCo2e || 0), 0) || 0;

  const scopeIcon = (scope: number) => {
    if (scope === 1) return <Flame className="h-3.5 w-3.5" />;
    if (scope === 2) return <Zap className="h-3.5 w-3.5" />;
    return <Link2 className="h-3.5 w-3.5" />;
  };

  const doubleCheckBadgeClass = (status: EntryDoubleCheckStatus) => {
    if (status === "verified") return "border-green-500 text-green-700 dark:text-green-400";
    if (status === "review") return "border-amber-500 text-amber-700 dark:text-amber-400";
    return "border-red-500 text-red-700 dark:text-red-400";
  };

  const doubleCheckIcon = (status: EntryDoubleCheckStatus) => {
    if (status === "verified") return <ShieldCheck className="h-3 w-3 mr-1" />;
    if (status === "review") return <Info className="h-3 w-3 mr-1" />;
    return <ShieldAlert className="h-3 w-3 mr-1" />;
  };

  const checkIcon = (status: CheckStatus) => {
    if (status === "pass") return <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />;
    if (status === "warn") return <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />;
    return <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />;
  };

  if (loadingProject || loadingEntries) {
    return (
      <div className="p-6 space-y-4 max-w-7xl mx-auto">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (projectFailed) return <div className="p-4 md:p-8"><ProjectAccessNotice state="error" retry={() => void retryProject()} /></div>;
  if (entriesFailed) return <div className="space-y-3 p-4 md:p-8"><h1 className="text-2xl">{project?.name}</h1><p role="alert">Saved entries could not be loaded. No zero total or all-clear result is available.</p><Button onClick={() => void retryEntries()}>Retry saved entries</Button></div>;
  if (!project) {
    return (
      <div className="p-6 max-w-7xl mx-auto">
        <p className="text-muted-foreground">Project not found.</p>
        <Link href="/projects"><Button variant="outline" className="mt-4">Back</Button></Link>
      </div>
    );
  }

  const renderEntryTable = (scopeEntries: EmissionEntry[], scopeNum: number) => (
    <div className="overflow-x-auto">
      {scopeNum === 3 && scopeEntries.length > 0 && (() => {
        const baselineCats = SCOPE3_CATEGORIES.filter(c => BASELINE_RECOMMENDED.includes(c.key));
        return (
          <div className="border-b px-4 py-3 bg-muted/20" data-testid="scope3-coverage-bar">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">Baseline coverage:</span>
              {baselineCats.map(cat => {
                const catEntries = scopeEntries.filter(e => e.scopeCategory === cat.scopeCategory);
                const covered = catEntries.length > 0;
                const boundary = effectiveBoundary(project.inventoryBoundary, 3, cat.scopeCategory);
                const noAddPrompt = boundary?.status === "excluded" || boundary?.status === "not_relevant";
                return (
                  <div
                    key={cat.key}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      covered
                        ? "border-green-200 bg-green-50 text-green-700 dark:border-green-800/60 dark:bg-green-950/30 dark:text-green-400"
                        : "border-border/50 bg-background/40 text-muted-foreground"
                    }`}
                    data-testid={`coverage-chip-${cat.key}`}
                  >
                    {covered ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <div className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-current" />
                    )}
                    <span>{cat.shortTitle}</span>
                    {covered && (
                      <span className="rounded-full bg-green-100 dark:bg-green-900/40 px-1.5 py-px text-[10px] font-bold leading-none text-green-700 dark:text-green-400" aria-label={`${catEntries.length} entries`}>
                        {catEntries.length}
                      </span>
                    )}
                    <span className={`rounded-full px-1.5 py-px text-[10px] font-medium leading-none ${
                      boundary?.status === "excluded" || boundary?.status === "not_relevant"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                        : boundary?.status === "applicable"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                          : boundary?.status === "awaiting_assessment"
                            ? "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300"
                            : "bg-muted text-muted-foreground"
                    }`}>
                      {boundary ? boundaryStatuses[boundary.status] : "Unrecorded"}
                    </span>
                    {!covered && !noAddPrompt && canWrite ? (
                      <button
                        type="button"
                        onClick={() => {
                          setScope3CategoryKey(cat.key);
                          setSelectedScope(3);
                          setSelectedCategory(cat.scopeCategory);
                          setEntryUnitValue(preferredUnit(cat.unit));
                          setEntryMethod("manual");
                          setEntryDialogOpen(true);
                        }}
                        className="rounded text-[10px] font-semibold text-primary hover:underline leading-none"
                        data-testid={`coverage-add-${cat.key}`}
                      >
                        Add
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
      {scopeEntries.length === 0 ? (
        scopeNum === 3 ? (
          <div className="px-4 py-8 space-y-5" data-testid="empty-scope-3">
            <div className="flex flex-col items-center text-center text-muted-foreground">
              <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center mb-3">
                <Link2 className="h-6 w-6 opacity-40" />
              </div>
              <p className="text-sm font-medium">No Scope 3 entries yet</p>
              <p className="text-xs mt-1 max-w-xs">
                Capture value chain emissions: business travel, supply chain, waste, and more.
              </p>
            </div>
            {canWrite && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground text-center">Jump to a common category</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SCOPE3_CATEGORIES.filter((c) => BASELINE_RECOMMENDED.includes(c.key)).map((cat) => (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => {
                          setScope3CategoryKey(cat.key);
                          setSelectedScope(3);
                          setSelectedCategory(cat.scopeCategory);
                          setEntryUnitValue(preferredUnit(cat.unit));
                          setEntryMethod("manual");
                          setEntryDialogOpen(true);
                        }}
                        className="flex items-center gap-3 rounded-lg border bg-card p-3 text-left hover-elevate"
                        data-testid={`shortcut-scope3-${cat.key}`}
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-primary text-xs font-bold">
                          {cat.number}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium leading-tight">{cat.shortTitle}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{cat.exampleAmount}</p>
                        </div>
                        <span
                          className="shrink-0 inline-flex items-center rounded-md border border-input bg-background text-xs font-medium h-7 px-2.5 text-foreground"
                          data-testid={`shortcut-scope3-${cat.key}-add`}
                        >
                          Add data
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1 text-muted-foreground"
                    onClick={() => setEntryDialogOpen(true)}
                    data-testid="button-add-entry-scope-3-empty"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Scope 3 Entry
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
        <div className="px-4 py-8 space-y-5" data-testid={`empty-scope-${scopeNum}`}>
          <div className="flex flex-col items-center text-center text-muted-foreground">
            <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center mb-3">
              {scopeNum === 1 ? <Flame className="h-6 w-6 opacity-40" /> : <Zap className="h-6 w-6 opacity-40" />}
            </div>
            <p className="text-sm font-medium">No Scope {scopeNum} entries yet</p>
            <p className="text-xs mt-1 max-w-xs">
              {scopeNum === 1
                ? "Add direct emission sources like combustion, company vehicles, or refrigerants."
                : "Log purchased electricity, steam, heating, or cooling."}
            </p>
          </div>
          {canWrite && (
            <>
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground text-center">Jump to a common source</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(scopeNum === 1 ? SCOPE1_SHORTCUTS : SCOPE2_SHORTCUTS).map((shortcut) => (
                    <button
                      key={shortcut.key}
                      type="button"
                      onClick={() => {
                        setSelectedScope(scopeNum);
                        setSelectedCategory(shortcut.category);
                        setEntryUnitValue(suggestedUnit(shortcut.defaultUnit, shortcut.category));
                        setEntryMethod("manual");
                        setEntryDialogOpen(true);
                      }}
                      className="flex items-center gap-3 rounded-lg border bg-card p-3 text-left hover-elevate"
                      data-testid={`shortcut-scope${scopeNum}-${shortcut.key}`}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                        <shortcut.Icon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium leading-tight">{shortcut.label}</p>
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{shortcut.hint}</p>
                      </div>
                      <span
                        className="shrink-0 inline-flex items-center rounded-md border border-input bg-background text-xs font-medium h-7 px-2.5 text-foreground"
                        data-testid={`shortcut-scope${scopeNum}-${shortcut.key}-add`}
                      >
                        Add data
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-center">
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1 text-muted-foreground"
                  onClick={() => setEntryDialogOpen(true)}
                  data-testid={`button-add-entry-scope-${scopeNum}-empty`}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Scope {scopeNum} Entry
                </Button>
              </div>
            </>
          )}
        </div>
        )
      ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Description</TableHead>
            <TableHead className="hidden sm:table-cell">Category</TableHead>
            <TableHead className="hidden md:table-cell text-right">Activity Data</TableHead>
            <TableHead className="text-right">kgCO2e</TableHead>
            <TableHead className="hidden lg:table-cell">Data Quality</TableHead>
            <TableHead className="hidden sm:table-cell">Verification</TableHead>
            <TableHead className="hidden lg:table-cell">Cost</TableHead>
            <TableHead className="w-[72px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(
            scopeEntries.map((entry) => {
              const ef = factors?.find((f) => f.id === entry.emissionFactorId);
              const applied = resolveAppliedFactor(entry, ef, factorRequestState);
              return (
                <TableRow key={entry.id} data-testid={`row-entry-${entry.id}`}>
                  <TableCell>
                    <div>
                      <p className="text-sm font-medium">{entry.description}</p>
                      <button type="button" className="mt-1 text-xs text-primary underline" onClick={() => setAppliedFactorEntryId(entry.id)} data-testid={`view-applied-factor-${entry.id}`}>View applied factor and calculation</button>
                      {applied.kind !== "direct" && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {applied.basis === "linked-library" ? "Linked library record (no historical snapshot)" : "Saved factor"}: {applied.name} · {applied.source}
                        </p>
                      )}
                      {entry.customEmissionFactor != null && !entry.emissionFactorId && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Custom EF: {entry.customEmissionFactor} ({entry.customFactorSource})
                        </p>
                      )}
                      {entry.notes && <p className="text-xs text-muted-foreground mt-0.5">{entry.notes}</p>}
                      {entry.splitNotes && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Split: {entry.percentageSplit}% - {entry.splitNotes}
                        </p>
                      )}
                      {entry.evidenceReference && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Evidence: {entry.evidenceReference}
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Badge variant="secondary" className="text-xs">
                      {entry.scope === 3 ? getScope3CategoryLabel(entry.scopeCategory) : entry.scopeCategory}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-right text-sm">
                    {entry.calculationMethod?.startsWith("Direct entry")
                      ? <span className="text-muted-foreground italic">Direct</span>
                      : <>{entry.activityData.toLocaleString()} {entry.activityUnit}{canWrite && <button type="button" className="ml-2 text-primary underline text-xs" data-testid={`edit-activity-${entry.id}`} onClick={() => { setActivityEditEntry(entry); setEditQuantity(String(entry.activityData)); setEditUnit(entry.activityUnit); }}>Edit quantity / unit</button>}</>
                    }
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium">
                    {(entry.totalCo2e || 0).toFixed(2)}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <Badge variant="outline" className="text-xs">
                      {entry.dataQuality}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {(() => {
                      const result = verificationByEntry.get(entry.id);
                      if (!result) {
                        return (
                          <Badge variant="outline" className="text-xs text-muted-foreground">
                            Checking…
                          </Badge>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() => setDoubleCheckEntryId(entry.id)}
                          data-testid={`button-double-check-${entry.id}`}
                          title="View the automated data double-check"
                        >
                          <Badge
                            variant="outline"
                            className={`text-xs cursor-pointer hover-elevate ${doubleCheckBadgeClass(result.status)}`}
                          >
                            {doubleCheckIcon(result.status)}
                            {DOUBLE_CHECK_STATUS_LABELS[result.status]}
                            {(result.failed > 0 || result.warnings > 0) && (
                              <span className="ml-1 opacity-70">
                                ({result.failed > 0 ? `${result.failed}✕` : `${result.warnings}!`})
                              </span>
                            )}
                          </Badge>
                        </button>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">
                    {entry.cost ? `${entry.costCurrency} ${entry.cost.toLocaleString()}` : "-"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      {canWrite && <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11"
                        title="Change emission factor"
                        onClick={() => setFactorEditEntryId(entry.id)}
                        data-testid={`button-change-factor-${entry.id}`}
                      >
                        <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>}
                      {canWrite && <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteEntryConfirm(entry.id)}
                        data-testid={`button-delete-entry-${entry.id}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      )}
    </div>
  );

  const categories = selectedScope === 1
    ? scopeCategories[1]
    : selectedScope === 2
    ? scopeCategories[2]
    : scopeCategories[3];

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto">
      <InventoryStepper project={project} />
      {canWrite && <NextStepBanner project={project} />}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex flex-col items-start gap-1 sm:flex-row sm:gap-3 min-w-0">
          <Button asChild variant="ghost" size="icon" className="-ml-2 sm:ml-0 sm:mt-0.5 shrink-0" data-testid="button-back-project">
            <Link href={client ? `/clients/${client.id}` : "/projects"} aria-label={client ? `Back to ${client.name}` : "Back to projects"}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight break-words" data-testid="text-project-name">{project.name}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {client?.name} &middot; {project.reportingPeriodStart} to {project.reportingPeriodEnd}
              {project.baselineYear ? ` \u00b7 Baseline: ${project.baselineYear}` : ""}
              {" \u00b7 "}GHG Protocol Corporate Standard
            </p>
            <div className="mt-1"><ProjectLocationEditor project={project} canEdit={canWrite && !project.lockedAt} /></div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Reports dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" data-testid="button-reports-menu">
                <FileBarChart className="h-4 w-4 mr-1" /> Reports <ChevronDown className="h-3.5 w-3.5 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>Reports to submit</DropdownMenuLabel>
              <DropdownMenuItem onClick={downloadDocx} className="gap-2 items-start" data-testid="button-download-docx">
                <Download className="h-4 w-4 mt-0.5 shrink-0" />
                <div className="flex flex-col">
                  <span className="text-sm font-medium">Download report (.docx)</span>
                  <span className="text-xs text-muted-foreground">The formal GHG report you send to a client or regulator</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="gap-2 items-start">
                <Link href={`/projects/${id}/ghg-report`} data-testid="link-view-ghg-report">
                  <FileBarChart className="h-4 w-4 mt-0.5 shrink-0" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">Preview GHG report</span>
                    <span className="text-xs text-muted-foreground">Read the full report on screen first</span>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="gap-2 items-start">
                <Link href={`/projects/${id}/disclosures`} data-testid="link-view-disclosures">
                  <FileText className="h-4 w-4 mt-0.5 shrink-0" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">Framework disclosures</span>
                    <span className="text-xs text-muted-foreground">CDP, CSRD and VSME ready PDFs</span>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="gap-2 items-start">
                <Link href={`/projects/${id}/audit-document`} data-testid="link-view-audit-document">
                  <FileText className="h-4 w-4 mt-0.5 shrink-0" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">Audit trail document</span>
                    <span className="text-xs text-muted-foreground">Chain of custody for your auditor</span>
                  </div>
                </Link>
              </DropdownMenuItem>

              <DropdownMenuSeparator />
              <DropdownMenuLabel>Data &amp; sharing</DropdownMenuLabel>
              <DropdownMenuItem onClick={downloadReport} className="gap-2 items-start" data-testid="button-download-report">
                <Download className="h-4 w-4 mt-0.5 shrink-0" />
                <div className="flex flex-col">
                  <span className="text-sm font-medium">Data export (.csv)</span>
                  <span className="text-xs text-muted-foreground">Every entry with its full calculation</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setShareOpen(true)} data-testid="menu-share-client">
                <Link2 className="h-4 w-4 mr-2" /> Share with client
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTemplatesOpen(true)} data-testid="menu-templates">
                <LayoutTemplate className="h-4 w-4 mr-2" /> Templates
              </DropdownMenuItem>

              <DropdownMenuSeparator />
              <DropdownMenuLabel>Prepare &amp; review tools</DropdownMenuLabel>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/compare`} data-testid="link-view-compare">
                  <GitCompareArrows className="h-4 w-4 mr-2" /> Year-over-year
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/reduction-plan`} data-testid="link-view-reduction-plan">
                  <TrendingDown className="h-4 w-4 mr-2" /> Reduction plan
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/scope3-screening`} data-testid="link-view-scope3-screening">
                  <ListChecks className="h-4 w-4 mr-2" /> Scope 3 screening
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/category-3`} data-testid="link-view-cat3">
                  <Fuel className="h-4 w-4 mr-2" /> Category 3 calculator
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/data-collection`} data-testid="link-view-data-collection">
                  <ClipboardList className="h-4 w-4 mr-2" /> Data collection
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/projects/${id}/suppliers`} data-testid="link-view-suppliers">
                  <Truck className="h-4 w-4 mr-2" /> Supplier data
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Add Entry dialog */}
          {canWrite && project.lockedAt && (
            <Button disabled title="Signed off and locked. An admin can reopen it to add entries." data-testid="button-add-entry-locked">
              <Plus className="h-4 w-4 mr-1" /> Add Entry
            </Button>
          )}
          {canWrite && !project.lockedAt && <Dialog open={entryDialogOpen} onOpenChange={(open) => { setEntryDialogOpen(open); if (!open) { resetFactorSelection(); setEntryMethod(null); } }}>
            <DialogTrigger asChild>
              <Button data-testid="button-add-entry">
                <Plus className="h-4 w-4 mr-1" /> Add Entry
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>
                  {entryMethod === "guided"
                    ? "Answer a few questions"
                    : entryMethod === "manual"
                    ? "Add entry manually"
                    : entryMethod === "scope3"
                    ? "Choose Scope 3 category"
                    : "Add emission data"}
                </DialogTitle>
              </DialogHeader>

              {/* Method chooser */}
              {entryMethod === null && (
                <div className="space-y-3" data-testid="entry-method-chooser">
                  {(entries?.length ?? 0) === 0 ? (
                    <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="first-entry-hint">
                      <Sparkles className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                      <p className="text-muted-foreground"><span className="font-medium text-foreground">New here? Start with the guided questions.</span> They ask in plain language and cover only what your <Link href={`/projects/${id}/boundary`} className="font-medium text-primary underline underline-offset-2" data-testid="first-entry-hint-boundary">boundary</Link> marks in scope. Done this before? Any method below works.</p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Pick whatever's easiest — we'll handle the carbon math for you.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setEntryMethod("guided")}
                    className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                    data-testid="method-guided"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">Answer a few questions</p>
                      <p className="text-xs text-muted-foreground">Plain-language prompts — the easiest way to start.</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => { setEntryDialogOpen(false); setEntryMethod(null); navigate(`/import?project=${id}&mode=csv`); }}
                    className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                    data-testid="method-upload"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">Upload a spreadsheet (CSV or Excel)</p>
                      <p className="text-xs text-muted-foreground">Import many rows at once with smart column matching.</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => { setEntryDialogOpen(false); setEntryMethod(null); navigate(`/import?project=${id}&mode=pdf`); }}
                    className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                    data-testid="method-pdf"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium flex items-center gap-1.5">
                        Scan a document (PDF)
                        <Badge variant="secondary" className="text-[10px] px-1.5">Auto</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">Pull data straight from utility bills, receipts, or invoices.</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setEntryMethod("scope3")}
                    className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                    data-testid="method-scope3"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Link2 className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium flex items-center gap-1.5">
                        Enter Scope 3 data
                        <Badge variant="secondary" className="text-[10px] px-1.5">15 categories</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">Pick a GHG Protocol category — pre-fills units and factors.</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setEntryMethod("manual")}
                    className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                    data-testid="method-manual"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <PencilLine className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">Enter the details manually</p>
                      <p className="text-xs text-muted-foreground">Full control over factors, units, and details.</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>
                </div>
              )}

              {/* Scope 3 category picker */}
              {entryMethod === "scope3" && (
                <div className="space-y-3" data-testid="scope3-category-picker">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 w-fit gap-1"
                    onClick={() => setEntryMethod(null)}
                    data-testid="button-method-back-scope3"
                  >
                    <ArrowLeft className="h-4 w-4" /> Choose another way
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    Select the GHG Protocol category that best matches your activity. We'll pre-fill the form with the right units and factor suggestions.
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {SCOPE3_CATEGORIES.map((cat) => (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => {
                          setScope3CategoryKey(cat.key);
                          setSelectedScope(3);
                          setSelectedCategory(cat.scopeCategory);
                          setEntryUnitValue(preferredUnit(cat.unit));
                          setScope3FactorDialogOpen(true);
                        }}
                        className="w-full flex items-center gap-3 rounded-lg border p-3 text-left hover-elevate"
                        data-testid={`scope3-cat-${cat.key}`}
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-primary text-xs font-bold">
                          {cat.number}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-medium">{cat.shortTitle}</p>
                            <Badge
                              variant={cat.priority === "high" ? "default" : "secondary"}
                              className="text-[10px] px-1.5"
                            >
                              {cat.priority === "high" ? "Common" : cat.priority === "medium" ? "Often applicable" : "Where relevant"}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{cat.what.split(".")[0]}.</p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Guided quick questions */}
              {entryMethod === "guided" && id && (
                <div className="space-y-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-2 w-fit gap-1"
                    onClick={() => setEntryMethod(null)}
                    data-testid="button-method-back-guided"
                  >
                    <ArrowLeft className="h-4 w-4" /> Choose another way
                  </Button>
                  <QuickQuestions
                    projectId={id}
                    projectCountry={project?.country ?? undefined}
                    onDone={() => { setEntryDialogOpen(false); setEntryMethod(null); }}
                  />
                </div>
              )}

              {/* Manual entry form */}
              {entryMethod === "manual" && (
              <form onSubmit={handleCreateEntry} className="space-y-4">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 w-fit gap-1"
                  onClick={() => {
                    if (scope3CategoryKey) {
                      setEntryMethod("scope3");
                      setScope3CategoryKey(null);
                      setEntryUnitValue("");
                      setSelectedFactorId("");
                      setSelectedFactorCategory("");
                      setSelectedFactorSubcategory("");
                      setEntryMode("database");
                    } else {
                      setEntryMethod(null);
                    }
                  }}
                  data-testid="button-method-back-manual"
                >
                  <ArrowLeft className="h-4 w-4" /> {scope3CategoryKey ? "Back to categories" : "Choose another way"}
                </Button>

                {/* Scope 3 category pre-fill banner */}
                {scope3CategoryKey && (() => {
                  const cat = SCOPE3_CATEGORIES.find((c) => c.key === scope3CategoryKey);
                  if (!cat) return null;
                  const simplestMethod = cat.trackingMethods.find((m) => m.difficulty === "easy") ?? cat.trackingMethods[0];
                  return (
                    <>
                      <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="scope3-prefill-banner">
                        <Link2 className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <span className="font-medium text-foreground">Pre-filled for {cat.shortTitle} (Cat {cat.number}).</span>
                          <span className="text-muted-foreground ml-1">Scope, category, and unit hint are already set. Add a description and activity data to continue.</span>
                        </div>
                      </div>

                      {/* Data collection tips collapsible */}
                      <Collapsible defaultOpen={false}>
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="w-full flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20 px-3 py-2 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-950/40 transition-colors"
                            data-testid="button-toggle-scope3-data-tips"
                          >
                            <div className="flex items-center gap-2">
                              <BookOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span className="text-amber-800 dark:text-amber-300">Data collection tips for {cat.shortTitle}</span>
                            </div>
                            <ChevronDown className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                          </button>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="rounded-b-md border border-t-0 border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/10 px-3 py-3 space-y-3" data-testid="scope3-data-tips-content">
                            {/* Where to find the data */}
                            <div>
                              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mb-1.5">Where to find the data</p>
                              <ul className="space-y-1">
                                {cat.dataSourceHints.map((hint, i) => (
                                  <li key={i} className="flex items-start gap-1.5 text-[11px] text-foreground/80">
                                    <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-amber-400 dark:bg-amber-500 shrink-0" />
                                    {hint}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            {/* What data you'll need */}
                            {simplestMethod && (
                              <div>
                                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mb-1.5">
                                  What you'll need
                                  <span className="ml-1.5 font-normal text-muted-foreground">({simplestMethod.label})</span>
                                </p>
                                <ul className="space-y-1">
                                  {simplestMethod.dataNeeded.map((item, i) => (
                                    <li key={i} className="flex items-start gap-1.5 text-[11px] text-foreground/80">
                                      <CheckCircle2 className="h-3 w-3 text-amber-500 dark:text-amber-400 mt-0.5 shrink-0" />
                                      {item}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </>
                  );
                })()}

                {/* Project location: drives automatic factor selection */}
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Location (for factor matching)</Label>
                  <ProjectLocationEditor project={project!} canEdit={canWrite} />
                </div>

                {/* Data collection guide collapsible */}
                <Collapsible defaultOpen={false}>
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="w-full flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs font-medium hover:bg-muted/40 transition-colors"
                      data-testid="button-toggle-collection-guide"
                    >
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-3.5 w-3.5 text-primary" />
                        <span>Not sure what to enter? Data collection guide</span>
                      </div>
                      <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="rounded-b-md border border-t-0 bg-muted/10 px-3 py-3 space-y-2.5">
                      {[
                        { scope: "Scope 1", color: "text-chart-1", examples: ["Natural gas — check your gas bill (kWh or therms)", "Diesel / petrol — from fuel card statements or receipts (litres)", "Refrigerants — from HVAC maintenance job sheets (kg)"] },
                        { scope: "Scope 2", color: "text-chart-2", examples: ["Electricity — from your electricity bill (kWh)", "District heat — from your heating network invoice (kWh or MWh)"] },
                        { scope: "Scope 3", color: "text-chart-3", examples: ["Business flights — booking system or travel expenses (passenger-km or destination)", "Employee commuting — HR headcount + survey on how people travel", "Waste — waste contractor invoice (kg by waste type)", "Purchased goods — accounts payable spend by category (£ or $)"] },
                      ].map((s) => (
                        <div key={s.scope}>
                          <p className={`text-[11px] font-semibold ${s.color} mb-1`}>{s.scope}</p>
                          <ul className="space-y-0.5">
                            {s.examples.map((ex) => (
                              <li key={ex} className="flex gap-1.5 text-xs text-muted-foreground">
                                <CheckCircle2 className="h-3 w-3 text-primary mt-0.5 shrink-0" /> {ex}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      <div className="pt-1 border-t">
                        <p className="text-xs text-muted-foreground">Need a full step-by-step guide? Try the <a href="/data-planner" className="text-primary underline underline-offset-2">Data Collection Planner</a>.</p>
                      </div>
                    </div>
                  </CollapsibleContent>
                </Collapsible>

                {/* Required fields section */}
                <div className="rounded-md border bg-muted/20 px-3 py-2 mb-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Required fields</p>
                </div>

                <div className="space-y-1.5">
                  <Label>Scope <span className="text-red-500">*</span></Label>
                  <Select value={String(selectedScope)} onValueChange={(v) => { setSelectedScope(Number(v)); setSelectedCategory(""); resetFactorSelection(); }}>
                    <SelectTrigger data-testid="select-scope">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Scope 1 — Direct emissions (fuel, vehicles, refrigerants)</SelectItem>
                      <SelectItem value="2">Scope 2 — Purchased electricity or heat</SelectItem>
                      <SelectItem value="3">Scope 3 — Supply chain, travel, waste</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">GHG Protocol classification. Not sure? Scope 1 = things you burn on-site, Scope 2 = your electricity bill, Scope 3 = everything else.</p>
                </div>

                <div className="space-y-1.5">
                  <Label>Category <span className="text-red-500">*</span></Label>
                  <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                    <SelectTrigger data-testid="select-category">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((cat) => (
                        <SelectItem key={cat.key} value={cat.key}>{cat.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">The specific type of activity — determines how this entry appears in your GHG Protocol report.</p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="entry-desc">Description <span className="text-red-500">*</span></Label>
                  <Input id="entry-desc" name="description" required placeholder="e.g. Natural gas — Office boiler, Jan–Jun" data-testid="input-entry-description" onChange={(e) => setEntryDescription(e.target.value)} />
                  <p className="text-xs text-muted-foreground">A short label for this emission source. Be specific — it's what you'll see in the register and audit trail.</p>
                </div>

                {entryMode !== "direct" && (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="entry-activity">Quantity <span className="text-red-500">*</span></Label>
                      <Input id="entry-activity" name="activityData" type="number" step="any" required data-testid="input-entry-activity" />
                      <p className="text-xs text-muted-foreground">How much was consumed — e.g. 5000 kWh, 200 litres, 1500 km.</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="entry-unit">Unit <span className="text-red-500">*</span></Label>
                      <Input
                        id="entry-unit"
                        name="activityUnit"
                        required
                        placeholder={isUSCountry(project.country) ? "US gallons, miles, lb, kWh" : "kWh, litres, km"}
                        value={entryUnitValue}
                        onChange={(e) => setEntryUnitValue(e.target.value)}
                        data-testid="input-entry-unit"
                      />
                      <p className="text-xs text-muted-foreground">Use the unit on your source document. Compatible units are converted before calculation. Specify US gallons or UK imperial gallons, and metric tonnes or US short tons.</p>
                      <ActivityConversion unit={entryUnitValue} factorUnit={entryMode === "database" ? selectedFactor?.unit : undefined} />
                    </div>
                  </div>
                )}

                {/* Emission source section */}
                <p className="text-xs text-muted-foreground">Where this goes: {project.name}, Scope {selectedScope}{selectedCategory ? ` — ${selectedCategory.replace(/_/g, " ")}` : ""}. The quantity is multiplied by the selected factor (after compatible unit conversion) and included in project totals and reports. Keep the source document in Evidence Reference; review or correct the saved entry in the table below. Measured activity, estimated activity, and spend-based estimates should be labeled with their actual data quality.</p>
                <div className="rounded-md border bg-muted/20 px-3 py-2 mt-2 mb-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">How to calculate emissions <span className="text-red-500">*</span></p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-sm text-muted-foreground">
                      {entryMode === "database" && "Pick a published factor from the library. With a project location set, the matching factor fills in automatically."}
                      {entryMode === "custom" && "Enter your own factor if you have one from a supplier or standard."}
                      {entryMode === "direct" && "You already have the CO2e total — paste it directly."}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button type="button" variant={entryMode === "database" ? "default" : "outline"} size="sm" onClick={() => { setEntryMode("database"); setSelectedFactorId(""); }} data-testid="button-mode-database">
                        Factor library
                      </Button>
                      <Button type="button" variant={entryMode === "custom" ? "default" : "outline"} size="sm" onClick={() => { setEntryMode("custom"); setSelectedFactorId(""); }} data-testid="button-mode-custom">
                        Custom factor
                      </Button>
                      <Button type="button" variant={entryMode === "direct" ? "default" : "outline"} size="sm" onClick={() => { setEntryMode("direct"); setSelectedFactorId(""); }} data-testid="button-mode-direct">
                        Known total
                      </Button>
                    </div>
                  </div>
                  {entryMode === "direct" ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="direct-co2e">Total Emissions <span className="text-red-500">*</span></Label>
                          <Input id="direct-co2e" name="directCo2e" type="number" step="any" required placeholder="e.g. 125.5" data-testid="input-direct-co2e" />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Unit <span className="text-red-500">*</span></Label>
                          <Select name="directCo2eUnit" defaultValue="kgCO2e">
                            <SelectTrigger data-testid="select-direct-unit">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="kgCO2e">kgCO2e</SelectItem>
                              <SelectItem value="tCO2e">tCO2e (tonnes)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="direct-source">Source / Reference <span className="text-muted-foreground text-xs font-normal">(recommended)</span></Label>
                        <Input id="direct-source" name="directSource" placeholder="e.g. Third-party audit report, utility provider" data-testid="input-direct-source" />
                        <p className="text-xs text-muted-foreground">Where this number came from — helps with audit documentation.</p>
                      </div>
                    </div>
                  ) : entryMode === "custom" ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label>Factor (kgCO2e / unit) <span className="text-red-500">*</span></Label>
                          <Input name="customFactor" type="number" step="any" placeholder="e.g. 0.233" data-testid="input-custom-factor" />
                          <p className="text-xs text-muted-foreground">Enter kgCO2e per {entryUnitValue || "entered activity unit"}. If the source factor uses another unit, add it to the factor library with its original unit, then select it above. Do not relabel a per-litre factor as per-US-gallon.</p>
                          <p className="text-xs text-muted-foreground">Headwaters multiplies this by your quantity.</p>
                        </div>
                        <div className="space-y-1.5">
                          <Label>Source <span className="text-muted-foreground text-xs font-normal">(recommended)</span></Label>
                          <Input name="customFactorSource" placeholder="e.g. DESNZ 2026, Supplier EPD" data-testid="input-custom-factor-source" />
                          <p className="text-xs text-muted-foreground">Where the factor came from — recorded in the audit trail.</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <FactorRecommendationPanel
                        projectId={id}
                        scope={selectedScope}
                        scopeCategory={selectedCategory}
                        description={entryDescription}
                        unit={entryUnitValue}
                        selectedFactorId={selectedFactorId}
                        onUse={(f) => {
                          setSelectedFactorCategory(f.category ?? "");
                          setSelectedFactorSubcategory(f.subcategory ?? "");
                          setSelectedFactorId(f.id);
                          setAutoPickedFactorId("");
                          if (!entryUnitValue) setEntryUnitValue(preferredUnit(f.unit));
                        }}
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <Select value={selectedFactorCategory} onValueChange={(v) => { setSelectedFactorCategory(v); setSelectedFactorSubcategory(""); setSelectedFactorId(""); }}>
                          <SelectTrigger data-testid="select-factor-category">
                            <SelectValue placeholder="Factor category" />
                          </SelectTrigger>
                          <SelectContent>
                            {factorCategories.map((cat) => (
                              <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {factorSubcategories.length > 0 && (
                          <Select value={selectedFactorSubcategory} onValueChange={(v) => { setSelectedFactorSubcategory(v); setSelectedFactorId(""); }}>
                            <SelectTrigger data-testid="select-factor-subcategory">
                              <SelectValue placeholder="Subcategory" />
                            </SelectTrigger>
                            <SelectContent>
                              {factorSubcategories.map((sub) => (
                                <SelectItem key={sub} value={sub}>{sub}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      <Select value={selectedFactorId} onValueChange={factorId => {
                        setSelectedFactorId(factorId);
                        const factor = factors?.find(f => f.id === factorId);
                        if (factor && !entryUnitValue) setEntryUnitValue(preferredUnit(factor.unit));
                      }}>
                        <SelectTrigger data-testid="select-emission-factor">
                          <SelectValue placeholder={
                            !selectedFactorCategory
                              ? "Select a category first"
                              : `${filteredFactors.length} factors available`
                          } />
                        </SelectTrigger>
                        <SelectContent>
                          {filteredFactors.map((f) => (
                            <SelectItem key={f.id} value={f.id}>
                              {f.activityType} ({f.co2eFactor} {f.unit}) - {f.region}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {locationPick && selectedFactorId === locationPick.factor.id && (
                        <p className="flex items-center gap-1 text-xs text-primary" data-testid="text-location-auto-factor">
                          <MapPin className="h-3 w-3" /> Picked for this project's location: {locationPick.label}. You can choose another factor.
                        </p>
                      )}
                      {!project?.country && selectedFactorCategory && (
                        <p className="text-xs text-muted-foreground">Set the project location above and Headwaters picks the matching factor automatically.</p>
                      )}

                      {selectedFactor && (
                        <div className="rounded-md border p-3 text-xs space-y-1 bg-muted/30">
                          <div className="flex items-center gap-1 font-medium">
                            <Info className="h-3 w-3" />
                            Factor Details
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-muted-foreground">
                            <span>Source: {selectedFactor.source} {selectedFactor.sourceYear}</span>
                            <span>GWP: {selectedFactor.gwpSource}</span>
                            <span>CO2e: {selectedFactor.co2eFactor} {selectedFactor.unit}</span>
                            <span>
                              {selectedFactor.isMarketBased ? "Market-based" : "Location-based"}
                            </span>
                            <span>CO2: {selectedFactor.co2Factor}</span>
                            <span>CH4: {selectedFactor.ch4Factor}</span>
                            <span>N2O: {selectedFactor.n2oFactor}</span>
                            <span>Region: {selectedFactor.region}</span>
                          </div>
                          {selectedFactor.sourceFile && (
                            <p className="text-muted-foreground pt-1 border-t" data-testid="text-factor-trace">
                              Traceable to {selectedFactor.sourceFile}, {selectedFactor.sourceLocation}
                              {selectedFactor.sourceLicense ? ` · ${selectedFactor.sourceLicense}` : ""}
                              {selectedFactor.sourceUrl && <> · <a className="underline" href={selectedFactor.sourceUrl} target="_blank" rel="noreferrer">publisher record</a></>}
                            </p>
                          )}
                          {selectedFactor.gasCoverage === "ch4_n2o" && (
                            <p className="text-amber-700 dark:text-amber-400">This factor covers CH4 and N2O only. Add the fuel's CO2 as a separate entry.</p>
                          )}
                          {selectedFactor.methodology && (
                            <p className="text-muted-foreground pt-1 border-t">
                              {selectedFactor.methodology}
                            </p>
                          )}
                          {selectedFactor.notes && (
                            <p className="text-muted-foreground italic">
                              {selectedFactor.notes}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* A couple of fields worth filling now */}
                <div className="rounded-md border bg-muted/20 px-3 py-2 mt-2 mb-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">A couple more <span className="font-normal normal-case">(optional, but worth it)</span></p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="entry-quality">Data quality</Label>
                    <Select name="dataQuality" defaultValue="measured">
                      <SelectTrigger data-testid="select-data-quality">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {dataQualityOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">Measured = meter or invoice. Estimated = approximate. Shown as a confidence rating on reports.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="entry-evidence">Evidence reference</Label>
                    <Input id="entry-evidence" name="evidenceReference" placeholder="e.g. Invoice #INV-2024-0831, meter reading 4521" data-testid="input-entry-evidence" />
                    <p className="text-xs text-muted-foreground">The document or reference number behind this entry. Makes sign-off and audits easier.</p>
                  </div>
                </div>

                {/* Advanced options stay collapsed so the form reads short */}
                <Collapsible defaultOpen={false}>
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="w-full flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs font-medium hover:bg-muted/40 transition-colors"
                      data-testid="button-toggle-advanced-entry"
                    >
                      <span className="text-muted-foreground uppercase tracking-wide">Advanced options</span>
                      <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="space-y-4 pt-3">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="entry-split">% Split</Label>
                          <Input id="entry-split" name="percentageSplit" type="number" step="any" min="0" max="100" placeholder="100" data-testid="input-entry-split" />
                          <p className="text-xs text-muted-foreground">Only if emissions are shared across entities (e.g. 60% to this site).</p>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="entry-split-notes">Split notes</Label>
                          <Input id="entry-split-notes" name="splitNotes" placeholder="e.g. 60% allocated to this tenant" data-testid="input-entry-split-notes" />
                          <p className="text-xs text-muted-foreground">Explain the allocation basis for the audit trail.</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="entry-cost">Cost</Label>
                          <Input id="entry-cost" name="cost" type="number" step="any" data-testid="input-entry-cost" />
                          <p className="text-xs text-muted-foreground">Optional — enables cost-per-tonne analysis in reports.</p>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="entry-currency">Currency</Label>
                          <Input id="entry-currency" name="costCurrency" defaultValue="USD" data-testid="input-entry-currency" />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="entry-uncertainty">Uncertainty (± %, optional)</Label>
                        <Input id="entry-uncertainty" name="uncertaintyPct" inputMode="decimal" className="max-w-[10rem]" placeholder="e.g. 5" data-testid="input-entry-uncertainty" />
                        <p className="text-xs text-muted-foreground">How far off this number could be, at 95% confidence. A utility meter is about ±2%, a spend estimate ±50%. Leave blank to use a default from its data quality.</p>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="entry-notes">Notes</Label>
                        <Textarea id="entry-notes" name="notes" placeholder="Anything useful to remember — seasonal adjustments, data gaps, caveats…" data-testid="input-entry-notes" />
                        <p className="text-xs text-muted-foreground">Visible to your team. Not shown in formal reports.</p>
                      </div>
                    </div>
                  </CollapsibleContent>
                </Collapsible>

                <Button type="submit" className="w-full" disabled={createEntryMutation.isPending} data-testid="button-submit-entry">
                  {createEntryMutation.isPending ? "Adding..." : "Add Entry"}
                </Button>
              </form>
              )}
            </DialogContent>
          </Dialog>}
        </div>
      </div>

      <InventoryWorkspace project={project} />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Emissions</p>
            <p className="text-xl font-bold mt-1" data-testid="text-project-total">{formatEmissions(totalCo2e)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-2">
            <Flame className="h-4 w-4 text-chart-1" />
            <div>
              <p className="text-xs text-muted-foreground">Scope 1</p>
              <p className="text-sm font-bold">{formatEmissions(scope1Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0))}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-2">
            <Zap className="h-4 w-4 text-chart-2" />
            <div>
              <p className="text-xs text-muted-foreground">Scope 2</p>
              <p className="text-sm font-bold">{formatEmissions(scope2Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0))}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-2">
            <Link2 className="h-4 w-4 text-chart-3" />
            <div>
              <p className="text-xs text-muted-foreground">Scope 3</p>
              <p className="text-sm font-bold">{formatEmissions(scope3Entries.reduce((s, e) => s + (e.totalCo2e || 0), 0))}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {verification && verification.summary.total > 0 && (() => {
        const { total, verified, review, failed } = verification.summary;
        const tone = failed > 0 ? "text-red-600 dark:text-red-400" : review > 0 ? "text-amber-600 dark:text-amber-400" : "text-green-600 dark:text-green-400";
        const StatusIcon = failed > 0 ? XCircle : review > 0 ? AlertTriangle : CheckCircle2;
        const headline = failed > 0
          ? `${failed} ${failed === 1 ? "entry" : "entries"} to fix`
          : review > 0
          ? `${review} ${review === 1 ? "entry" : "entries"} to check`
          : "All entries passed";
        return (
          <Card className="mb-6" data-testid="card-verification-summary">
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-start gap-3">
                <StatusIcon className={`mt-0.5 h-5 w-5 shrink-0 ${tone}`} />
                <div>
                  <p className={`font-serif text-lg font-medium ${tone}`} data-testid="text-verification-score">{headline}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    We double-check every entry's math, completeness, and evidence. {verified} of {total} passed.
                  </p>
                </div>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href={`/data-validation?project=${id}`}>Open data check <ChevronRight className="ml-1 h-3.5 w-3.5" /></Link>
              </Button>
            </CardContent>
          </Card>
        );
      })()}

      <InventoryBoundaryPanel project={project} entries={entries ?? []} canWrite={canWrite || isAdmin} />

      <ShareDialog projectId={id} open={shareOpen} onOpenChange={setShareOpen} />
      <TemplatesDialog projectId={id} open={templatesOpen} onOpenChange={setTemplatesOpen} locked={!!project.lockedAt} />
      <SignoffPanel project={project} />

      <DataQualityCard projectId={project.id} />
      <AssuranceCard projectId={project.id} />
      <BenchmarkCard projectId={project.id} />
      <UpgradeCard projectId={project.id} locked={!!project.lockedAt} />
      <TelemetryReadingsPanel projectId={id!} />

      <Tabs value={activeScopeTab} onValueChange={setActiveScopeTab}>
        <TabsList>
          <TabsTrigger value="scope1" data-testid="tab-scope1">
            <Flame className="h-3.5 w-3.5 mr-1" /> Scope 1 ({scope1Entries.length})
          </TabsTrigger>
          <TabsTrigger value="scope2" data-testid="tab-scope2">
            <Zap className="h-3.5 w-3.5 mr-1" /> Scope 2 ({scope2Entries.length})
          </TabsTrigger>
          <TabsTrigger value="scope3" data-testid="tab-scope3">
            <Link2 className="h-3.5 w-3.5 mr-1" /> Scope 3 ({scope3Entries.length})
          </TabsTrigger>
        </TabsList>
        <TabsContent value="scope1">
          <Card>
            <CardContent className="p-0">
              {loadingEntries ? <Skeleton className="h-32 m-4" /> : renderEntryTable(scope1Entries, 1)}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="scope2">
          <Card>
            <CardContent className="p-0">
              {loadingEntries ? <Skeleton className="h-32 m-4" /> : renderEntryTable(scope2Entries, 2)}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="scope3">
          <Card>
            <CardContent className="p-0">
              {loadingEntries ? <Skeleton className="h-32 m-4" /> : renderEntryTable(scope3Entries, 3)}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <Dialog open={!!activityEditEntry} onOpenChange={open => { if (!open) setActivityEditEntry(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit activity quantity and unit</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This changes only this saved entry. Switching project country never changes saved quantities. Enter the quantity and unit together as shown on your source document.</p>
          <Label htmlFor="edit-activity-quantity">Quantity</Label>
          <Input id="edit-activity-quantity" type="number" min="0" step="any" value={editQuantity} onChange={e => setEditQuantity(e.target.value)} />
          <Label htmlFor="edit-activity-unit">Activity unit</Label>
          <Input id="edit-activity-unit" value={editUnit} onChange={e => setEditUnit(e.target.value)} />
          {(() => {
            const factor = factors?.find(f => f.id === activityEditEntry?.emissionFactorId);
            return <ActivityConversion quantity={Number(editQuantity)} unit={editUnit} factorUnit={factor?.unit || activityEditEntry?.activityUnit} />;
          })()}
          <Button disabled={updateActivityMutation.isPending || !editQuantity || !editUnit || !Number.isFinite(Number(editQuantity)) || Number(editQuantity) <= 0} onClick={() => updateActivityMutation.mutate()}>Save quantity and recalculate</Button>
        </DialogContent>
      </Dialog>

      {(() => {
        const editEntry = entries?.find(e => e.id === factorEditEntryId);
        return (
          <FactorSearchDialog
            open={factorEditEntryId !== null}
            onOpenChange={(open) => { if (!open) setFactorEditEntryId(null); }}
            initialScope={editEntry?.scope as 1 | 2 | 3 | undefined}
            initialScopeCategory={editEntry?.scopeCategory ?? undefined}
            initialUnit={editEntry?.activityUnit ?? undefined}
            countryFilter={project?.country ?? undefined}
            location={projectLocation}
            onSelect={(factor) => {
              if (factorEditEntryId) {
                updateFactorMutation.mutate({ entryId: factorEditEntryId, emissionFactorId: factor.id });
              }
            }}
          />
        );
      })()}

      {/* Scope 3 category entry — factor selection dialog (opens after category is chosen) */}
      <FactorSearchDialog
        open={scope3FactorDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setScope3FactorDialogOpen(false);
            setEntryMethod("manual");
          }
        }}
        initialScope={3}
        initialScopeCategory={selectedCategory || undefined}
        initialUnit={entryUnitValue || undefined}
        countryFilter={project?.country ?? undefined}
        location={projectLocation}
        onSelect={(factor) => {
          setSelectedFactorId(factor.id);
          setEntryMode("database");
          setScope3FactorDialogOpen(false);
          setEntryMethod("manual");
        }}
      />

      <AlertDialog open={!!deleteEntryConfirm} onOpenChange={(v) => { if (!v) setDeleteEntryConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription>
              This emission entry will be permanently removed from the project. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-entry">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleteEntryConfirm) { deleteEntryMutation.mutate(deleteEntryConfirm); setDeleteEntryConfirm(null); } }}
              data-testid="button-confirm-delete-entry"
            >
              Delete Entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!doubleCheckEntryId} onOpenChange={(v) => { if (!v) setDoubleCheckEntryId(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto" aria-describedby={undefined}>
          {(() => {
            const entry = entries?.find((e) => e.id === doubleCheckEntryId);
            const result = doubleCheckEntryId ? verificationByEntry.get(doubleCheckEntryId) : undefined;
            if (!entry || !result) return null;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    {doubleCheckIcon(result.status)}
                    {DOUBLE_CHECK_STATUS_LABELS[result.status]}
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <p className="text-sm font-medium" data-testid="text-double-check-entry">{entry.description}</p>
                    <p className="text-xs text-muted-foreground">
                      Scope {entry.scope} · {result.passed}/{result.total} checks passed
                    </p>
                  </div>
                  <ul className="space-y-3" data-testid="list-double-check">
                    {result.checks.map((c) => (
                      <li key={c.id} className="flex gap-2.5" data-testid={`check-${c.id}`}>
                        {checkIcon(c.status)}
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{c.label}</p>
                          <p className="text-xs text-muted-foreground">{c.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <AppliedFactorDetails entry={entry} factor={factors?.find(f => f.id === entry.emissionFactorId)} factorState={factorRequestState} />

                  <div className="border-t pt-3 flex gap-2 text-xs text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-muted-foreground" />
                    <p>
                      This is an automated check, not a sign-off. When the whole inventory is ready,
                      confirm it once with <span className="font-medium text-foreground">Sign-off</span> on the project page.
                    </p>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
      <Dialog open={!!appliedFactorEntryId} onOpenChange={open => { if (!open) setAppliedFactorEntryId(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Saved factor and calculation</DialogTitle></DialogHeader>
          {(() => {
            const entry = entries?.find(e => e.id === appliedFactorEntryId);
            return entry ? <><p className="text-sm font-medium">{entry.description}</p><AppliedFactorDetails entry={entry} factor={factors?.find(f => f.id === entry.emissionFactorId)} factorState={factorRequestState} /><p className="text-xs text-muted-foreground">To correct the activity or factor, close this read-only view and use this entry's edit controls in the table. Check the source first; edits recalculate emissions.</p><Link href={`/data-validation?project=${encodeURIComponent(id!)}`}><Button variant="outline">Open validation for this project</Button></Link></> : <p className="text-sm text-muted-foreground">This entry is not available in the current project.</p>;
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
