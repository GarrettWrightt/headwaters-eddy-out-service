import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { COUNTRY_LIST } from "@/lib/guided-questions";
import { SCOPE3_CATEGORIES, BASELINE_RECOMMENDED } from "@/lib/scope3-categories";
import {
  Droplets,
  Flame,
  Zap,
  Link2,
  MapPin,
  BookOpen,
  AlertCircle,
  Download,
  Eye,
  ArrowRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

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
  scope3: Record<string, boolean>;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fromBase64Url = (encoded: string): string => {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

const toBase64Url = (str: string): string => {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const defaultProfile = (): BusinessProfile => ({
  name: "",
  industry: "",
  country: "",
  employeeCount: "",
  hasVehicles: false,
  hasGasHeating: false,
  hasRefrigeration: false,
  hasElectricity: true,
  hasDistrictHeat: false,
  scope3: Object.fromEntries(
    SCOPE3_CATEGORIES.map((c) => [c.key, BASELINE_RECOMMENDED.includes(c.key)])
  ),
});

// ── Component ─────────────────────────────────────────────────────────────────

export default function SharedChecklist() {
  const { toast } = useToast();
  const [profile, setProfile] = useState<BusinessProfile>(defaultProfile());
  const [invalid, setInvalid] = useState(false);
  const [expandedCat, setExpandedCat] = useState<string | null>(null);

  // Decode share param on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get("share");
    if (!encoded) {
      setInvalid(true);
      return;
    }
    try {
      const json = fromBase64Url(encoded);
      const parsed = JSON.parse(json) as Partial<BusinessProfile>;
      setProfile((prev) => ({
        ...prev,
        ...parsed,
        scope3: { ...prev.scope3, ...(parsed.scope3 ?? {}) },
      }));
    } catch {
      setInvalid(true);
    }
  }, []);

  // Derived plan (mirrors data-planner logic)
  const plan = useMemo(() => {
    const items: Array<{
      scope: 1 | 2 | 3;
      label: string;
      why: string;
      dataNeeded: string[];
      sources: string[];
      unit: string;
      difficulty: "easy" | "medium" | "hard";
    }> = [];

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
        dataNeeded: [
          "Kg of refrigerant recharged per service",
          "Refrigerant type (e.g. R134a, R410A, R32)",
        ],
        sources: ["HVAC/refrigeration maintenance reports", "Engineer job sheets"],
        unit: "kg",
        difficulty: "easy",
      });
    }
    if (profile.hasElectricity) {
      items.push({
        scope: 2,
        label: "Purchased electricity",
        why: "The grid electricity you buy has emissions associated with its generation.",
        dataNeeded: [
          "Total kWh consumed over the reporting period",
          "Your electricity supplier (for market-based reporting)",
        ],
        sources: [
          "Electricity bills",
          "Smart meter portal",
          "Landlord energy statement if in shared premises",
        ],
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
      });
    }

    return items;
  }, [profile]);

  const difficultyColor = (d: "easy" | "medium" | "hard") =>
    d === "easy"
      ? "border-green-400 text-green-700 dark:text-green-400"
      : d === "medium"
      ? "border-amber-400 text-amber-700 dark:text-amber-400"
      : "border-red-400 text-red-700 dark:text-red-400";

  // CSV export (mirrors data-planner)
  const downloadCSV = () => {
    const year = new Date().getFullYear();
    const orgName = profile.name || "Organisation";
    const scopeLabel: Record<number, string> = { 1: "Scope 1", 2: "Scope 2", 3: "Scope 3" };
    const csvEscape = (value: string) => {
      const str = String(value);
      if (str.includes('"') || str.includes(",") || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const headers = ["Scope", "Item", "Difficulty", "Data Needed", "Sources", "Unit", "Status"];
    const rows = plan.map((item) => [
      scopeLabel[item.scope],
      item.label,
      item.difficulty,
      item.dataNeeded.join("; "),
      item.sources.join("; "),
      item.unit,
      "",
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map(csvEscape).join(","))
      .join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName =
      orgName
        .replace(/[^a-z0-9]/gi, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "") || "organisation";
    a.href = url;
    a.download = `${safeName}-data-checklist-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const escHtml = (str: string) =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const downloadChecklist = () => {
    const year = new Date().getFullYear();
    const orgName = escHtml(profile.name || "Organisation");
    const countryName = COUNTRY_LIST.find((c) => c.code === profile.country)?.name ?? null;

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
                <ul class="item-list">${item.dataNeeded.map((d) => `<li>→ ${escHtml(d)}</li>`).join("")}</ul>
              </div>
              <div class="col-box">
                <div class="col-label">Where to find it</div>
                <ul class="item-list">${item.sources.map((s) => `<li>☐ ${escHtml(s)}</li>`).join("")}</ul>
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
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 820px; margin: 0 auto; padding: 32px 28px; color: #111; font-size: 13px; line-height: 1.5; }
    h1 { font-size: 22px; font-weight: 700; margin: 0 0 4px; }
    .meta { color: #6b7280; font-size: 12px; margin-bottom: 6px; }
    .divider { border: none; border-top: 2px solid #e5e7eb; margin: 18px 0; }
    .scope-section { margin-bottom: 28px; }
    .scope-header { font-size: 14px; font-weight: 600; padding: 6px 10px; border-radius: 5px; margin-bottom: 12px; }
    .scope-1 { background: #fff7ed; color: #9a3412; border-left: 4px solid #fb923c; }
    .scope-2 { background: #eff6ff; color: #1e3a8a; border-left: 4px solid #60a5fa; }
    .scope-3 { background: #f0fdf4; color: #14532d; border-left: 4px solid #4ade80; }
    .item { border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px 14px; margin-bottom: 10px; page-break-inside: avoid; }
    .item-header { margin-bottom: 8px; }
    .checkbox-row { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
    .checkbox { width: 14px; height: 14px; border: 1.5px solid #9ca3af; border-radius: 3px; flex-shrink: 0; margin-top: 2px; }
    .item-title { font-size: 13px; font-weight: 600; flex: 1; }
    .item-why { font-size: 11px; color: #6b7280; margin: 5px 0 0 22px; }
    .badge { display: inline-block; font-size: 10px; padding: 1px 7px; border-radius: 4px; border: 1px solid #d1d5db; white-space: nowrap; flex-shrink: 0; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
    .col-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 4px; padding: 8px 10px; }
    .col-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #9ca3af; margin-bottom: 6px; }
    .item-list { list-style: none; padding: 0; margin: 0; }
    .item-list li { font-size: 11px; color: #374151; padding: 2px 0; }
    .summary-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px 16px; margin-bottom: 20px; font-size: 12px; }
    .footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; text-align: center; }
    @media print { body { padding: 12px 16px; } @page { margin: 1.5cm 1.5cm; } }
  </style>
</head>
<body>
  <h1>Data Collection Checklist</h1>
  <div class="meta">${orgName}${profile.industry ? ` · ${escHtml(profile.industry)}` : ""}${countryName ? ` · ${escHtml(countryName)}` : ""} · Reporting year ${year}${profile.employeeCount ? ` · ${escHtml(profile.employeeCount)} employees` : ""}</div>
  <hr class="divider" />
  <div class="summary-box">This checklist covers <strong>${plan.length} data item${plan.length !== 1 ? "s" : ""}</strong> tailored to your organisation. For each item, tick the checkbox once you have collected the data and can enter it into your GHG inventory.</div>
  ${scopeSections}
  <div class="footer">Generated by Headwaters Carbon Accounting · ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</div>
  <script>window.onload = function() { window.print(); }<\/script>
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) {
      toast({
        title: "Pop-up blocked",
        description: "Please allow pop-ups for this site, then try again.",
        variant: "destructive",
      });
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  // ── Invalid / missing share param ────────────────────────────────────────────

  if (invalid) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <nav className="border-b">
          <div className="max-w-4xl mx-auto px-6 flex items-center gap-2.5 h-14">
            <div className="h-7 w-7 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm">Headwaters</span>
          </div>
        </nav>
        <div className="flex-1 flex items-center justify-center px-6">
          <div className="text-center max-w-sm space-y-4">
            <AlertCircle className="h-10 w-10 text-muted-foreground mx-auto" />
            <h1 className="text-xl font-bold">This link looks invalid</h1>
            <p className="text-sm text-muted-foreground">
              The share link may be incomplete or corrupted. Ask the sender to copy it again from
              their Data Collection Planner.
            </p>
            <Link href="/data-planner">
              <Button data-testid="button-shared-checklist-make-own">
                Make your own plan <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Main render ───────────────────────────────────────────────────────────────

  const countryName = COUNTRY_LIST.find((c) => c.code === profile.country)?.name;

  return (
    <div className="min-h-screen bg-background">
      {/* Minimal nav */}
      <nav className="border-b sticky top-0 z-50 bg-background/95 backdrop-blur">
        <div className="max-w-4xl mx-auto px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm">Headwaters</span>
          </div>
          <Link href="/register">
            <Button size="sm" variant="outline" data-testid="button-shared-checklist-signup">
              Create your own plan <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
            </Button>
          </Link>
        </div>
      </nav>

      <div className="p-4 md:p-8 space-y-6 max-w-[860px] mx-auto">
        {/* Read-only banner */}
        <div className="flex items-center gap-2.5 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
          <Eye className="h-4 w-4 text-primary shrink-0" />
          <p className="text-sm text-foreground">
            <span className="font-semibold">View-only plan</span> — this is a shared data
            collection checklist. To create and edit your own plan,{" "}
            <Link href="/register" className="underline underline-offset-2 text-primary hover:text-primary/80">
              sign up free
            </Link>
            .
          </p>
        </div>

        {/* Plan header card */}
        <Card>
          <CardContent className="p-5">
            <div>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-lg font-bold">
                    Data collection plan for {profile.name || "your organisation"}
                  </h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {plan.length > 0 ? (
                      <>
                        This plan covers{" "}
                        <strong>{plan.length} data item{plan.length !== 1 ? "s" : ""}</strong>{" "}
                        tailored to this organisation. Each one includes where to find the data and
                        how hard it is to collect.
                      </>
                    ) : (
                      "No data items were selected for this plan."
                    )}
                  </p>
                  {profile.industry && (
                    <p className="text-xs text-muted-foreground mt-1">{profile.industry}</p>
                  )}
                  {countryName && (
                    <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-primary" />
                      Emission factors matched to{" "}
                      <strong className="text-foreground">{countryName}</strong>
                    </p>
                  )}
                </div>

                {plan.length > 0 && (
                  <div className="flex gap-2 shrink-0 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={downloadCSV}
                      data-testid="button-shared-download-csv"
                    >
                      <Download className="h-4 w-4 mr-1.5" />
                      Download as CSV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={downloadChecklist}
                      data-testid="button-shared-download-checklist"
                    >
                      <Download className="h-4 w-4 mr-1.5" />
                      Download checklist
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {plan.length === 0 && (
          <Card>
            <CardContent className="py-10 flex flex-col items-center text-center gap-3">
              <AlertCircle className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No data items in this plan.</p>
            </CardContent>
          </Card>
        )}

        {/* Group by scope */}
        {([1, 2, 3] as const).map((scopeNum) => {
          const scopeItems = plan.filter((i) => i.scope === scopeNum);
          if (scopeItems.length === 0) return null;
          const scopeLabel =
            scopeNum === 1
              ? "Scope 1 — Direct emissions"
              : scopeNum === 2
              ? "Scope 2 — Purchased energy"
              : "Scope 3 — Value chain";
          const ScopeIcon = scopeNum === 1 ? Flame : scopeNum === 2 ? Zap : Link2;
          const iconColor =
            scopeNum === 1
              ? "text-chart-1"
              : scopeNum === 2
              ? "text-chart-2"
              : "text-chart-3";

          return (
            <div key={scopeNum} className="space-y-3">
              <div className="flex items-center gap-2 pt-2">
                <ScopeIcon className={`h-5 w-5 ${iconColor}`} />
                <h3 className="font-semibold text-base">{scopeLabel}</h3>
                <Badge variant="secondary" className="text-xs">
                  {scopeItems.length} item{scopeItems.length !== 1 ? "s" : ""}
                </Badge>
              </div>

              {scopeItems.map((item, idx) => (
                <Collapsible
                  key={idx}
                  open={expandedCat === `${scopeNum}-${idx}`}
                  onOpenChange={(open) =>
                    setExpandedCat(open ? `${scopeNum}-${idx}` : null)
                  }
                >
                  <Card
                    className="border-l-4"
                    style={{
                      borderLeftColor:
                        scopeNum === 1
                          ? "var(--chart-1)"
                          : scopeNum === 2
                          ? "var(--chart-2)"
                          : "var(--chart-3)",
                    }}
                  >
                    <CardContent className="p-4 space-y-3">
                      <CollapsibleTrigger asChild>
                        <div
                          className="flex items-start justify-between gap-2 flex-wrap cursor-pointer"
                          data-testid={`shared-item-${scopeNum}-${idx}`}
                        >
                          <div>
                            <p className="font-semibold text-sm">{item.label}</p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed max-w-prose">
                              {item.why}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${difficultyColor(item.difficulty)}`}
                            >
                              {item.difficulty} to collect
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              {item.unit}
                            </Badge>
                            {expandedCat === `${scopeNum}-${idx}` ? (
                              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </div>
                        </div>
                      </CollapsibleTrigger>

                      <CollapsibleContent>
                        <div className="grid sm:grid-cols-2 gap-3 pt-1">
                          <div className="rounded-md border bg-muted/20 p-2.5">
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
                              What to collect
                            </p>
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
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
                              Where to find it
                            </p>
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
                      </CollapsibleContent>
                    </CardContent>
                  </Card>
                </Collapsible>
              ))}
            </div>
          );
        })}

        {/* CTA footer */}
        <Card className="mt-4 border-primary/20 bg-primary/5">
          <CardContent className="p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <p className="font-semibold text-sm">Want to build your own plan?</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Answer a few questions about your business and Headwaters will generate a
                personalised data collection checklist for free.
              </p>
            </div>
            <Link href="/data-planner">
              <Button size="sm" className="shrink-0" data-testid="button-shared-checklist-cta">
                Create my own plan <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
