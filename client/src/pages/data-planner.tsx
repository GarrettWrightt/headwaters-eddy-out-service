import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { COUNTRY_LIST } from "@/lib/guided-questions";
import { SCOPE3_CATEGORIES as BASE_SCOPE3_CATEGORIES, BASELINE_RECOMMENDED, BASELINE_IF_APPLICABLE } from "@/lib/scope3-categories";
import { scope3ForCountry } from "@/lib/activity-guidance";
import {
  ClipboardList,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Zap,
  Link2,
  Building2,
  Users,
  Globe,
  MapPin,
  BookOpen,
  FileText,
  AlertCircle,
  Star,
  Info,
  Download,
  Loader2,
  ListChecks,
  Share2,
  Eye,
} from "lucide-react";
import type { Project, Client } from "@shared/schema";
import { countryUnitText, isUSCountry, preferredActivityUnit } from "@shared/activity-units";

// ── Types ─────────────────────────────────────────────────────────────────────

interface BusinessProfile {
  name: string;
  industry: string;
  country: string;
  employeeCount: string;
  hasVehicles: boolean;
  hasGasHeating: boolean;
  hasRefrigeration: boolean;
  hasElectricity: boolean;
  hasDistrictHeat: boolean;
  // scope 3 toggles keyed by cat key
  scope3: Record<string, boolean>;
}

const INDUSTRIES = [
  "Agriculture / Food & Beverage",
  "Construction & Real Estate",
  "Education",
  "Energy & Utilities",
  "Financial Services",
  "Healthcare",
  "Hospitality & Tourism",
  "IT & Software",
  "Legal & Professional Services",
  "Manufacturing",
  "Media & Entertainment",
  "Non-profit / Charity",
  "Retail & E-commerce",
  "Transport & Logistics",
  "Wholesale / Distribution",
  "Other",
];

const EMPLOYEE_RANGES = [
  "1–10",
  "11–50",
  "51–200",
  "201–500",
  "500+",
];

const STEPS = [
  { id: "intro", label: "About your business" },
  { id: "scope1", label: "Scope 1 — what you burn" },
  { id: "scope2", label: "Scope 2 — energy you buy" },
  { id: "scope3", label: "Scope 3 — your value chain" },
  { id: "plan", label: "Your data collection plan" },
];

// ── Component ─────────────────────────────────────────────────────────────────

export default function DataPlanner() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();

  const [step, setStep] = useState(0);
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [createdProjectId, setCreatedProjectId] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);

  const { data: projects } = useQuery<Project[]>({ queryKey: ["/api/projects"] });
  const { data: clients } = useQuery<Client[]>({ queryKey: ["/api/clients"] });

  const [profile, setProfile] = useState<BusinessProfile>({
    name: "",
    industry: "",
    country: "",
    employeeCount: "",
    hasVehicles: false,
    hasGasHeating: false,
    hasRefrigeration: false,
    hasElectricity: true,
    hasDistrictHeat: false,
    scope3: Object.fromEntries(BASE_SCOPE3_CATEGORIES.map((c) => [
      c.key,
      BASELINE_RECOMMENDED.includes(c.key),
    ])),
  });
  const SCOPE3_CATEGORIES = useMemo(() => BASE_SCOPE3_CATEGORIES.map(category => scope3ForCountry(category, profile.country)), [profile.country]);

  // ── Decode shared URL on mount ───────────────────────────────────────────────
  useEffect(() => {
    const params = new URLSearchParams(search);
    const encoded = params.get("share");
    if (!encoded) return;
    try {
      const json = fromBase64Url(encoded);
      const parsed = JSON.parse(json) as Partial<BusinessProfile>;
      setProfile((prev) => ({
        ...prev,
        ...parsed,
        scope3: { ...prev.scope3, ...(parsed.scope3 ?? {}) },
      }));
      setStep(4);
      setReadOnly(true);
    } catch {
      // ignore malformed share param
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── UTF-8-safe base64url helpers ────────────────────────────────────────────
  const toBase64Url = (str: string): string => {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  const fromBase64Url = (encoded: string): string => {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  };

  // ── Copy shareable link ─────────────────────────────────────────────────────
  const copyShareLink = () => {
    try {
      const encoded = toBase64Url(JSON.stringify(profile));
      const url = `${window.location.origin}/shared/checklist?share=${encoded}`;
      navigator.clipboard.writeText(url).then(() => {
        toast({ title: "Link copied!", description: "Anyone with this link can view your data collection plan." });
      }).catch(() => {
        toast({ title: "Copy failed", description: "Please copy the URL from your browser's address bar.", variant: "destructive" });
      });
    } catch {
      toast({ title: "Couldn't generate link", variant: "destructive" });
    }
  };

  const set = <K extends keyof BusinessProfile>(key: K, val: BusinessProfile[K]) =>
    setProfile((p) => ({ ...p, [key]: val }));

  const setScope3 = (key: string, val: boolean) =>
    setProfile((p) => ({ ...p, scope3: { ...p.scope3, [key]: val } }));

  const progressPct = Math.round((step / (STEPS.length - 1)) * 100);

  // ── Derived plan ────────────────────────────────────────────────────────────

  const plan = useMemo(() => {
    const items: Array<{
      scope: 1 | 2 | 3;
      label: string;
      why: string;
      dataNeeded: string[];
      sources: string[];
      unit: string;
      difficulty: "easy" | "medium" | "hard";
      category?: string;
    }> = [];

    // Scope 1
    if (profile.hasGasHeating) {
      items.push({
        scope: 1,
        label: "Natural gas consumption",
        why: "Your gas boiler or heating system burns fuel on-site.",
        dataNeeded: ["Total kWh (or therms) of natural gas used", "Number of months covered"],
        sources: ["Gas bills from your supplier", "Smart meter export", "Your facilities team"],
        unit: "kWh or therms",
        difficulty: "easy",
      });
    }
    if (profile.hasVehicles) {
      items.push({
        scope: 1,
        label: "Company vehicle fuel (diesel & petrol)",
        why: "Fuel burned by vehicles your organisation owns or controls.",
        dataNeeded: ["Total litres of diesel used", "Total litres of petrol used"],
        sources: ["Fuel card statements", "Fleet management system", "Driver expense claims"],
        unit: "litres",
        difficulty: "easy",
      });
    }
    if (profile.hasRefrigeration) {
      items.push({
        scope: 1,
        label: "Refrigerant top-ups (fugitive emissions)",
        why: "Refrigerant leaks from air-conditioning or refrigeration systems are potent greenhouse gases.",
        dataNeeded: ["Kg of refrigerant recharged per service", "Refrigerant type (e.g. R134a, R410A, R32)"],
        sources: ["HVAC/refrigeration maintenance reports", "Engineer job sheets"],
        unit: "kg",
        difficulty: "easy",
      });
    }

    // Scope 2
    if (profile.hasElectricity) {
      items.push({
        scope: 2,
        label: "Purchased electricity",
        why: "The grid electricity you buy has emissions associated with its generation.",
        dataNeeded: ["Total kWh consumed over the reporting period", "Your electricity supplier (for market-based reporting)"],
        sources: ["Electricity bills", "Smart meter portal", "Landlord energy statement if in shared premises"],
        unit: "kWh",
        difficulty: "easy",
      });
    }
    if (profile.hasDistrictHeat) {
      items.push({
        scope: 2,
        label: "Purchased district heating or steam",
        why: "Heat purchased from a district network has upstream emissions.",
        dataNeeded: ["Total kWh or MWh purchased"],
        sources: ["District heating invoices", "Your landlord or facilities manager"],
        unit: "kWh",
        difficulty: "easy",
      });
    }

    // Scope 3
    const selectedCats = SCOPE3_CATEGORIES.filter((c) => profile.scope3[c.key]);
    for (const cat of selectedCats) {
      const primary = cat.trackingMethods[0];
      items.push({
        scope: 3,
        label: cat.shortTitle,
        why: cat.what,
        dataNeeded: primary.dataNeeded,
        sources: cat.dataSourceHints,
        unit: cat.defaultUnit || cat.unit,
        difficulty: primary.difficulty,
        category: cat.title,
      });
    }

    return items.map(item => ({
      ...item,
      unit: isUSCountry(profile.country) && item.label === "Natural gas consumption" ? "US therms"
        : isUSCountry(profile.country) && item.scope === 2 && /heat|steam/i.test(item.label) ? "MMBtu" : preferredActivityUnit(item.unit, profile.country),
      dataNeeded: item.dataNeeded.map(text => isUSCountry(profile.country) && item.label === "Natural gas consumption" ? text.replace("Total kWh (or therms)", "Total billed US therms")
        : isUSCountry(profile.country) && item.scope === 2 && /heat|steam/i.test(item.label) ? text.replace(/kWh/g, "MMBtu") : countryUnitText(text, profile.country)),
      why: `${item.why} Where it goes: your selected project's Scope ${item.scope} ${item.label} entries. How it is used: activity is converted to the selected factor's published unit and multiplied to calculate emissions for scope totals and reports. Spend-based data remains an estimate. Review and correct saved quantities and factors in the project's entry table.`,
    }));
  }, [profile]);

  // ── Create project & navigate ───────────────────────────────────────────────

  const createProjectAndStart = async () => {
    if (!profile.name.trim()) {
      toast({ title: "Please enter your organisation name", variant: "destructive" });
      return;
    }
    setSavingProject(true);
    try {
      const year = new Date().getFullYear();
      const isBusiness = user?.userType === "business";
      let clientId = isBusiness ? user?.companyClientId : undefined;

      if (!clientId) {
        const clientRes = await apiRequest("POST", "/api/clients", {
          name: profile.name.trim(),
          industry: profile.industry || undefined,
          country: profile.country || undefined,
        });
        const client = await clientRes.json();
        clientId = client.id;
      }

      const projectRes = await apiRequest("POST", "/api/projects", {
        clientId,
        name: `${profile.name.trim()} — ${year}`,
        reportingPeriodStart: `${year}-01-01`,
        reportingPeriodEnd: `${year}-12-31`,
        baselineYear: String(year),
        country: profile.country || undefined,
      });
      const project = await projectRes.json();
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      setCreatedProjectId(project.id);
      toast({ title: "Project created!", description: "Now let's start adding your data." });
    } catch (err: any) {
      toast({ title: "Couldn't create project", description: err.message, variant: "destructive" });
    } finally {
      setSavingProject(false);
    }
  };

  const difficultyColor = (d: "easy" | "medium" | "hard") =>
    d === "easy" ? "border-green-400 text-green-700 dark:text-green-400"
    : d === "medium" ? "border-amber-400 text-amber-700 dark:text-amber-400"
    : "border-red-400 text-red-700 dark:text-red-400";

  // ── CSV export ──────────────────────────────────────────────────────────────

  const downloadCSV = () => {
    const year = new Date().getFullYear();
    const orgName = profile.name || "Organisation";
    const scopeLabel: Record<number, string> = { 1: "Scope 1", 2: "Scope 2", 3: "Scope 3" };

    const csvEscape = (value: string) => {
      const str = String(value);
      if (str.includes('"') || str.includes(',') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = ["Scope", "Item", "Difficulty", "Data Needed", "Sources", "Unit", "Where it goes / How it is used", "Status"];
    const rows = plan.map((item) => [
      scopeLabel[item.scope],
      item.label,
      item.difficulty,
      item.dataNeeded.join("; "),
      item.sources.join("; "),
      item.unit,
      item.why,
      "",
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map(csvEscape).join(","))
      .join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = orgName.replace(/[^a-z0-9]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "organisation";
    a.href = url;
    a.download = `${safeName}-data-checklist-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── PDF / Print export ──────────────────────────────────────────────────────

  const escHtml = (str: string) =>
    str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  const downloadChecklist = () => {
    const year = new Date().getFullYear();
    const orgName = escHtml(profile.name || "Organisation");
    const countryName = COUNTRY_LIST.find((c) => c.code === profile.country)?.name ?? null;
    const shareEncoded = toBase64Url(JSON.stringify(profile));
    const shareUrl = `${window.location.origin}${window.location.pathname}?share=${shareEncoded}`;

    const scopeLabels: Record<number, string> = {
      1: "Scope 1 — Direct emissions (fuel you burn on-site or in owned vehicles)",
      2: "Scope 2 — Purchased energy (electricity, heat, or cooling from a utility)",
      3: "Scope 3 — Value chain emissions (supply chain, travel, waste, etc.)",
    };

    const diffBadgeStyle: Record<string, string> = {
      easy: "border-color:#34d399;color:#065f46",
      medium: "border-color:#fbbf24;color:#92400e",
      hard: "border-color:#f87171;color:#991b1b",
    };

    const scopeSections = ([1, 2, 3] as const)
      .map((scopeNum) => {
        const scopeItems = plan.filter((i) => i.scope === scopeNum);
        if (scopeItems.length === 0) return "";

        const itemsHtml = scopeItems
          .map(
            (item) => `
          <div class="item">
            <div class="item-header">
              <div>
                <div class="checkbox-row">
                  <div class="checkbox"></div>
                  <span class="item-title">${escHtml(item.label)}</span>
                  <span class="badge" style="${diffBadgeStyle[item.difficulty]}">${escHtml(item.difficulty)} to collect</span>
                  <span class="badge">${escHtml(item.unit)}</span>
                </div>
                <p class="item-why">${escHtml(item.why)}</p>
              </div>
            </div>
            <div class="two-col">
              <div class="col-box">
                <div class="col-label">What to collect</div>
                <ul class="item-list">
                  ${item.dataNeeded.map((d) => `<li>→ ${escHtml(d)}</li>`).join("")}
                </ul>
              </div>
              <div class="col-box">
                <div class="col-label">Where to find it</div>
                <ul class="item-list">
                  ${item.sources.map((s) => `<li>☐ ${escHtml(s)}</li>`).join("")}
                </ul>
              </div>
            </div>
          </div>`
          )
          .join("");

        return `
        <div class="scope-section">
          <div class="scope-header scope-${scopeNum}">${scopeLabels[scopeNum]}</div>
          ${itemsHtml}
        </div>`;
      })
      .join("");

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Data Collection Checklist — ${orgName} ${year}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
      max-width: 820px;
      margin: 0 auto;
      padding: 32px 28px;
      color: #111;
      font-size: 13px;
      line-height: 1.5;
    }
    h1 { font-size: 22px; font-weight: 700; margin: 0 0 4px; }
    .meta { color: #6b7280; font-size: 12px; margin-bottom: 6px; }
    .divider { border: none; border-top: 2px solid #e5e7eb; margin: 18px 0; }
    .scope-section { margin-bottom: 28px; }
    .scope-header {
      font-size: 14px;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 5px;
      margin-bottom: 12px;
    }
    .scope-1 { background: #fff7ed; color: #9a3412; border-left: 4px solid #fb923c; }
    .scope-2 { background: #eff6ff; color: #1e3a8a; border-left: 4px solid #60a5fa; }
    .scope-3 { background: #f0fdf4; color: #14532d; border-left: 4px solid #4ade80; }
    .item {
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 12px 14px;
      margin-bottom: 10px;
      page-break-inside: avoid;
    }
    .item-header { margin-bottom: 8px; }
    .checkbox-row { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
    .checkbox {
      width: 14px;
      height: 14px;
      border: 1.5px solid #9ca3af;
      border-radius: 3px;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .item-title { font-size: 13px; font-weight: 600; flex: 1; }
    .item-why { font-size: 11px; color: #6b7280; margin: 5px 0 0 22px; }
    .badge {
      display: inline-block;
      font-size: 10px;
      padding: 1px 7px;
      border-radius: 4px;
      border: 1px solid #d1d5db;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 10px;
    }
    .col-box {
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 4px;
      padding: 8px 10px;
    }
    .col-label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #9ca3af;
      margin-bottom: 6px;
    }
    .item-list { list-style: none; padding: 0; margin: 0; }
    .item-list li { font-size: 11px; color: #374151; padding: 2px 0; }
    .summary-box {
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 12px 16px;
      margin-bottom: 20px;
      font-size: 12px;
    }
    .footer {
      margin-top: 32px;
      padding-top: 12px;
      border-top: 1px solid #e5e7eb;
      font-size: 10px;
      color: #9ca3af;
      text-align: center;
    }
    @media print {
      body { padding: 12px 16px; }
      @page { margin: 1.5cm 1.5cm; }
    }
  </style>
</head>
<body>
  <h1>Data Collection Checklist</h1>
  <div class="meta">
    ${orgName}${profile.industry ? ` · ${escHtml(profile.industry)}` : ""}${countryName ? ` · ${escHtml(countryName)}` : ""}
    · Reporting year ${year}${profile.employeeCount ? ` · ${escHtml(profile.employeeCount)} employees` : ""}
  </div>
  <hr class="divider" />
  <div class="summary-box">
    This checklist covers <strong>${plan.length} data item${plan.length !== 1 ? "s" : ""}</strong> tailored to your organisation.
    For each item, tick the checkbox once you have collected the data and can enter it into your GHG inventory.
  </div>
  ${scopeSections}
  <div class="footer">
    Generated by Headwaters Carbon Accounting · ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}<br/>
    View interactive version: <a href="${escHtml(shareUrl)}" style="color:#6b7280">${escHtml(shareUrl)}</a>
  </div>
  <script>window.onload = function() { window.print(); }<\/script>
</body>
</html>`;

    const win = window.open("", `_blank`);
    if (!win) {
      toast({ title: "Pop-up blocked", description: "Please allow pop-ups for this site, then try again.", variant: "destructive" });
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[860px] mx-auto">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <ClipboardList className="h-6 w-6 text-primary" />
          <h1 className="text-3xl font-bold tracking-tight">Data Collection Planner</h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Answer a few questions about your business and we'll build you a personalised, step-by-step list of exactly what data to collect for your GHG inventory.
        </p>
      </div>

      {/* Progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-medium">{STEPS[step].label}</span>
          <span>Step {step + 1} of {STEPS.length}</span>
        </div>
        <Progress value={progressPct} className="h-2" />
        <div className="flex gap-1 flex-wrap">
          {STEPS.map((s, i) => (
            <span
              key={s.id}
              className={`text-[10px] px-2 py-0.5 rounded-full border ${
                i === step
                  ? "bg-primary text-primary-foreground border-primary"
                  : i < step
                  ? "bg-primary/10 text-primary border-primary/30"
                  : "text-muted-foreground border-muted"
              }`}
            >
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {/* ── Step 0: About your business ────────────────────────────────────── */}
      {step === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5 text-primary" />
              Tell us about your organisation
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              This helps us tailor the plan to what's relevant for you — so you don't waste time on categories that don't apply.
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="biz-name">Organisation name <span className="text-red-500">*</span></Label>
              <Input
                id="biz-name"
                placeholder="e.g. Greenfield Bakeries Ltd"
                value={profile.name}
                onChange={(e) => set("name", e.target.value)}
                data-testid="input-planner-name"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Industry / sector</Label>
                <Select value={profile.industry} onValueChange={(v) => set("industry", v)}>
                  <SelectTrigger data-testid="select-planner-industry">
                    <SelectValue placeholder="Choose your industry…" />
                  </SelectTrigger>
                  <SelectContent>
                    {INDUSTRIES.map((ind) => (
                      <SelectItem key={ind} value={ind}>{ind}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Used to suggest which Scope 3 categories are most relevant.</p>
              </div>

              <div className="space-y-1.5">
                <Label>Number of employees</Label>
                <Select value={profile.employeeCount} onValueChange={(v) => set("employeeCount", v)}>
                  <SelectTrigger data-testid="select-planner-employees">
                    <SelectValue placeholder="Choose a range…" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYEE_RANGES.map((r) => (
                      <SelectItem key={r} value={r}>{r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                Country / region
              </Label>
              <Select value={profile.country} onValueChange={(v) => set("country", v)}>
                <SelectTrigger data-testid="select-planner-country">
                  <SelectValue placeholder="Select country…" />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRY_LIST.map((c) => (
                    <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Globe className="h-3 w-3" />
                Determines which emission factors we match to your data.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                onClick={() => {
                  if (!profile.name.trim()) {
                    toast({ title: "Please enter your organisation name", variant: "destructive" });
                    return;
                  }
                  setStep(1);
                }}
                data-testid="button-planner-next-0"
              >
                Next: Scope 1 <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 1: Scope 1 ───────────────────────────────────────────────── */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Flame className="h-5 w-5 text-chart-1" />
              Scope 1 — What does your organisation burn directly?
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Scope 1 covers emissions from fuel your organisation burns on-site or in vehicles you own or lease. Tick everything that applies — leave the rest blank.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
              {[
                {
                  key: "hasGasHeating" as const,
                  label: "Natural gas (boilers, furnaces, or heating systems)",
                  description: "Do you pay a gas bill for heating, hot water, or industrial processes? If your landlord pays it, you may need to ask them.",
                },
                {
                  key: "hasVehicles" as const,
                  label: "Company-owned or leased vehicles (cars, vans, trucks, forklifts)",
                  description: "Vehicles that your organisation owns, leases, or operates — not employee personal vehicles.",
                },
                {
                  key: "hasRefrigeration" as const,
                  label: "Refrigeration or air-conditioning systems",
                  description: "Any HVAC systems, cold rooms, display fridges, or freezers that get serviced with refrigerant top-ups. Check your maintenance records.",
                },
              ].map((item) => (
                <div key={item.key} className="flex items-start gap-3">
                  <Checkbox
                    id={item.key}
                    checked={profile[item.key]}
                    onCheckedChange={(v) => set(item.key, !!v)}
                    className="mt-0.5"
                    data-testid={`checkbox-${item.key}`}
                  />
                  <div>
                    <label htmlFor={item.key} className="text-sm font-medium cursor-pointer">{item.label}</label>
                    <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 flex gap-2 text-sm">
              <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="text-amber-800 dark:text-amber-300">
                <strong>Not sure?</strong> Select anything that might apply — you can always skip entering the data later if it turns out to be zero or not relevant.
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => setStep(0)} data-testid="button-planner-back-1">
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button onClick={() => setStep(2)} data-testid="button-planner-next-1">
                Next: Scope 2 <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 2: Scope 2 ───────────────────────────────────────────────── */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Zap className="h-5 w-5 text-chart-2" />
              Scope 2 — What energy do you buy from a utility?
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Scope 2 covers purchased energy — electricity, heat, or cooling that you buy from an outside supplier. This is usually straightforward to measure from your bills.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
              {[
                {
                  key: "hasElectricity" as const,
                  label: "Purchased electricity",
                  description: "Do you pay an electricity bill? This applies to almost every business — even if your landlord pays it and recharges you, it still counts.",
                },
                {
                  key: "hasDistrictHeat" as const,
                  label: "Purchased district heating, steam, or cooling",
                  description: "If you're in a building connected to a shared heat network or district heating system, and you pay for it separately. Common in some European cities.",
                },
              ].map((item) => (
                <div key={item.key} className="flex items-start gap-3">
                  <Checkbox
                    id={`s2-${item.key}`}
                    checked={profile[item.key]}
                    onCheckedChange={(v) => set(item.key, !!v)}
                    className="mt-0.5"
                    data-testid={`checkbox-s2-${item.key}`}
                  />
                  <div>
                    <label htmlFor={`s2-${item.key}`} className="text-sm font-medium cursor-pointer">{item.label}</label>
                    <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => setStep(1)} data-testid="button-planner-back-2">
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button onClick={() => setStep(3)} data-testid="button-planner-next-2">
                Next: Scope 3 <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 3: Scope 3 ───────────────────────────────────────────────── */}
      {step === 3 && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Link2 className="h-5 w-5 text-chart-3" />
                Scope 3 — Your value chain emissions
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Scope 3 covers everything that happens <em>outside</em> your organisation — from what you buy, to how your employees commute, to what happens to your products at end of life. There are 15 GHG Protocol categories. Below we explain each one and suggest which apply to you. For a <strong>first baseline</strong>, we've pre-selected the most common ones — review and adjust.
              </p>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2 text-xs mb-2">
                <span className="flex items-center gap-1"><Star className="h-3 w-3 text-primary" /> Recommended for most businesses</span>
                <span className="text-muted-foreground">|</span>
                <span className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-muted-foreground" /> Select if it applies to you</span>
              </div>
            </CardContent>
          </Card>

          {SCOPE3_CATEGORIES.map((cat) => {
            const isSelected = profile.scope3[cat.key];
            const isRecommended = BASELINE_RECOMMENDED.includes(cat.key);
            const isConditional = BASELINE_IF_APPLICABLE.includes(cat.key);
            const isExpanded = expandedCat === cat.key;

            return (
              <Card
                key={cat.key}
                className={`transition-all ${isSelected ? "border-primary/40 bg-primary/5" : ""}`}
                data-testid={`card-scope3-${cat.key}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id={`s3-${cat.key}`}
                      checked={isSelected}
                      onCheckedChange={(v) => setScope3(cat.key, !!v)}
                      className="mt-1"
                      data-testid={`checkbox-s3-${cat.key}`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <label htmlFor={`s3-${cat.key}`} className="text-sm font-semibold cursor-pointer">
                            {cat.title}
                          </label>
                          <div className="flex gap-1.5 mt-1 flex-wrap">
                            {isRecommended && (
                              <Badge variant="secondary" className="text-[10px] gap-1">
                                <Star className="h-2.5 w-2.5" /> Recommended
                              </Badge>
                            )}
                            {isConditional && (
                              <Badge variant="outline" className="text-[10px]">If applicable</Badge>
                            )}
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                cat.priority === "high" ? "border-primary text-primary" :
                                cat.priority === "medium" ? "border-amber-400 text-amber-700 dark:text-amber-400" :
                                "border-muted text-muted-foreground"
                              }`}
                            >
                              {cat.priority} priority
                            </Badge>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedCat(isExpanded ? null : cat.key)}
                          className="flex items-center gap-1 text-xs text-primary hover:underline shrink-0"
                          data-testid={`button-expand-${cat.key}`}
                        >
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          {isExpanded ? "Less" : "Learn more"}
                        </button>
                      </div>

                      <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                        {cat.what}
                      </p>

                      {isExpanded && (
                        <div className="mt-3 space-y-3 border-t pt-3">
                          <div>
                            <p className="text-xs font-semibold text-foreground mb-1">Who typically has this?</p>
                            <p className="text-xs text-muted-foreground">{cat.whoTypically}</p>
                          </div>

                          <div>
                            <p className="text-xs font-semibold text-foreground mb-1.5">Tracking methods:</p>
                            <div className="space-y-2">
                              {cat.trackingMethods.map((method, i) => (
                                <div key={i} className="rounded-md border bg-background p-2.5">
                                  <div className="flex items-center justify-between gap-2 mb-1">
                                    <span className="text-xs font-medium">{method.label}</span>
                                    <Badge variant="outline" className={`text-[10px] ${difficultyColor(method.difficulty)}`}>
                                      {method.difficulty}
                                    </Badge>
                                  </div>
                                  <p className="text-xs text-muted-foreground">{method.description}</p>
                                  <div className="mt-1.5">
                                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Data you'll need:</p>
                                    <ul className="mt-0.5 space-y-0.5">
                                      {method.dataNeeded.map((d, j) => (
                                        <li key={j} className="flex gap-1.5 text-xs text-muted-foreground">
                                          <span className="text-primary mt-0.5 shrink-0">•</span> {countryUnitText(d, profile.country)}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div>
                            <p className="text-xs font-semibold text-foreground mb-1">Where to find this data:</p>
                            <ul className="space-y-0.5">
                              {cat.dataSourceHints.map((hint, i) => (
                                <li key={i} className="flex gap-1.5 text-xs text-muted-foreground">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" /> {countryUnitText(hint, profile.country)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          <div className="flex items-center justify-between pt-2">
            <Button variant="ghost" onClick={() => setStep(2)} data-testid="button-planner-back-3">
              <ArrowLeft className="h-4 w-4 mr-1" /> Back
            </Button>
            <Button
              onClick={() => setStep(4)}
              data-testid="button-planner-next-3"
            >
              Generate my plan <ArrowRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* ── Step 4: Data collection plan ─────────────────────────────────── */}
      {step === 4 && (
        <div className="space-y-5">
          {readOnly && (
            <Card className="border-blue-300/50 bg-blue-50/60 dark:bg-blue-950/20 dark:border-blue-700/40">
              <CardContent className="p-4 flex items-start gap-3">
                <Eye className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <p className="text-sm text-blue-800 dark:text-blue-300">
                  You're viewing a shared data collection plan. This is a read-only snapshot — to build your own, <button className="underline font-medium hover:no-underline" onClick={() => { setReadOnly(false); setStep(0); }} data-testid="button-shared-start-own">start from scratch</button>.
                </p>
              </CardContent>
            </Card>
          )}
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <ListChecks className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h2 className="text-lg font-bold">
                        Your data collection plan for {profile.name || "your organisation"}
                      </h2>
                      <p className="text-sm text-muted-foreground mt-1">
                        Based on your answers, here are exactly <strong>{plan.length} data items</strong> to collect for your GHG baseline. Each one includes where to find it and how hard it is to get.
                      </p>
                      {profile.country && (
                        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-primary" />
                          Emission factors will be matched to <strong className="text-foreground">{COUNTRY_LIST.find(c => c.code === profile.country)?.name}</strong>
                        </p>
                      )}
                    </div>
                    {plan.length > 0 && (
                      <div className="flex gap-2 shrink-0 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={copyShareLink}
                          data-testid="button-copy-share-link"
                        >
                          <Share2 className="h-4 w-4 mr-1.5" />
                          Copy link
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={downloadCSV}
                          data-testid="button-download-checklist-csv"
                        >
                          <Download className="h-4 w-4 mr-1.5" />
                          Download as CSV
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={downloadChecklist}
                          data-testid="button-download-checklist"
                        >
                          <Download className="h-4 w-4 mr-1.5" />
                          Download checklist
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {plan.length === 0 && (
            <Card>
              <CardContent className="py-10 flex flex-col items-center text-center gap-3">
                <AlertCircle className="h-8 w-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">No items selected. Go back and tick the sources that apply to your business.</p>
                <Button variant="outline" onClick={() => setStep(1)}>Go back</Button>
              </CardContent>
            </Card>
          )}

          {/* Group by scope */}
          {([1, 2, 3] as const).map((scopeNum) => {
            const scopeItems = plan.filter((i) => i.scope === scopeNum);
            if (scopeItems.length === 0) return null;
            const scopeLabel = scopeNum === 1 ? "Scope 1 — Direct emissions" : scopeNum === 2 ? "Scope 2 — Purchased energy" : "Scope 3 — Value chain";
            const ScopeIcon = scopeNum === 1 ? Flame : scopeNum === 2 ? Zap : Link2;
            const iconColor = scopeNum === 1 ? "text-chart-1" : scopeNum === 2 ? "text-chart-2" : "text-chart-3";

            return (
              <div key={scopeNum} className="space-y-3">
                <div className="flex items-center gap-2 pt-2">
                  <ScopeIcon className={`h-5 w-5 ${iconColor}`} />
                  <h3 className="font-semibold text-base">{scopeLabel}</h3>
                  <Badge variant="secondary" className="text-xs">{scopeItems.length} item{scopeItems.length !== 1 ? "s" : ""}</Badge>
                </div>

                {scopeItems.map((item, idx) => (
                  <Card key={idx} className="border-l-4" style={{ borderLeftColor: scopeNum === 1 ? "var(--chart-1)" : scopeNum === 2 ? "var(--chart-2)" : "var(--chart-3)" }}>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <p className="font-semibold text-sm">{item.label}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed max-w-prose">{item.why}</p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <Badge variant="outline" className={`text-[10px] ${difficultyColor(item.difficulty)}`}>
                            {item.difficulty} to collect
                          </Badge>
                          <Badge variant="secondary" className="text-[10px]">{item.unit}</Badge>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="rounded-md border bg-muted/20 p-2.5">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">What to collect</p>
                          <ul className="space-y-1">
                            {item.dataNeeded.map((d, j) => (
                              <li key={j} className="flex gap-1.5 text-xs">
                                <span className="text-primary mt-0.5 shrink-0">→</span>
                                <span>{d}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-md border bg-muted/20 p-2.5">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Where to find it</p>
                          <ul className="space-y-1">
                            {item.sources.map((s, j) => (
                              <li key={j} className="flex gap-1.5 text-xs">
                                <BookOpen className="h-3 w-3 text-primary mt-0.5 shrink-0" />
                                <span className="text-muted-foreground">{s}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            );
          })}

          {/* Action buttons — hidden in read-only (shared link) mode */}
          {plan.length > 0 && !readOnly && (
            <Card className="mt-4">
              <CardContent className="p-5 space-y-3">
                <h3 className="font-semibold">Ready to start entering data?</h3>
                <p className="text-sm text-muted-foreground">
                  Create a project and start entering your data using the Guided Setup — it'll walk you through each item above one at a time.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!createdProjectId ? (
                    <Button onClick={createProjectAndStart} disabled={savingProject} data-testid="button-planner-create-project">
                      {savingProject ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Creating project…</>
                      ) : (
                        <>Create project &amp; start entering data <ArrowRight className="h-4 w-4 ml-1" /></>
                      )}
                    </Button>
                  ) : (
                    <Button onClick={() => navigate(`/projects/${createdProjectId}`)} data-testid="button-planner-go-project">
                      Open project <ArrowRight className="h-4 w-4 ml-1" />
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => {
                    localStorage.setItem("headwaters.planner_prefill", JSON.stringify({
                      country: profile.country,
                      name: profile.name,
                      hasGasHeating: profile.hasGasHeating,
                      hasVehicles: profile.hasVehicles,
                      hasRefrigeration: profile.hasRefrigeration,
                      hasElectricity: profile.hasElectricity,
                      hasDistrictHeat: profile.hasDistrictHeat,
                      scope3: profile.scope3,
                    }));
                    navigate("/guided");
                  }} data-testid="button-planner-go-guided">
                    Use Guided Setup wizard
                  </Button>
                  <Button variant="ghost" onClick={() => setStep(3)} data-testid="button-planner-back-4">
                    <ArrowLeft className="h-4 w-4 mr-1" /> Edit selections
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
