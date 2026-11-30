import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardFooter } from "@/components/ui/card";
import { BarChart3, Shield, FileCheck, Droplets, ArrowRight, TrendingDown, Globe, Database, CheckCircle, Check, Briefcase, Building2, Leaf, Users, Award, Zap, Star, ClipboardList, Users2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PLAN_TIERS, PLAN_NAMES } from "@shared/plan-tiers";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

const STARTER_FEATURES = [
  "Single-company workspace",
  "Unlimited emission entries & projects",
  "Full Scope 1, 2 & 3 tracking",
  "GHG Protocol & ISO 14064 reports",
  "PDF & CSV import wizards",
  "Data quality scoring & audit trail",
  "Up to 5 team seats",
];

const CONSULTANT_STD_FEATURES = [
  "Up to 5 client accounts (per year)",
  "Multi-client portfolio dashboard",
  "Per-client GHG reports with methodology appendix",
  "CSV & PDF import wizards",
  "Full Scope 1, 2 & 3 with market-based Scope 2",
  "Audit trail for ISO 14064-3 assurance",
  "Team collaboration",
];

const CONSULTANT_UNLIMITED_FEATURES = [
  "Unlimited client accounts",
  "Everything in Tributary",
  "Unlimited team seats",
  "Custom emission factors",
  "White-label report branding",
  "Priority support",
  "Advanced scenario modeling",
];

type BillingPeriod = "monthly" | "annual";

function DataChecklistCallout() {
  return (
    <div className="rounded-xl border bg-muted/40 px-4 py-3 flex items-start gap-3">
      <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
        <ClipboardList className="h-4 w-4 text-primary" />
      </div>
      <div>
        <p className="text-sm font-semibold mb-0.5">Not sure what data you'll need?</p>
        <p className="text-xs text-muted-foreground mb-1.5">
          Download the plain-English checklist — it explains exactly which bills and records to gather before you start.
        </p>
        <Link href="/data-checklist">
          <span className="text-xs text-primary font-medium hover:underline underline-offset-2 cursor-pointer" data-testid="turnstile-checklist-link">
            Download the Data Checklist →
          </span>
        </Link>
      </div>
    </div>
  );
}

interface PricingCardProps {
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  savingsPct: number;
  features: string[];
  billingPeriod: BillingPeriod;
  highlight?: boolean;
  badge?: string;
  testId: string;
  ctaTestId: string;
}

function TurnstilePricingCard({
  name,
  description,
  monthlyPrice,
  annualPrice,
  savingsPct,
  features,
  billingPeriod,
  highlight,
  badge,
  testId,
  ctaTestId,
}: PricingCardProps) {
  const annualMonthly = Math.round(annualPrice / 12);
  return (
    <Card className={cn("flex flex-col shadow-soft relative", highlight && "border-primary")} data-testid={testId}>
      {badge && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <Badge className="px-3 py-1 text-xs">{badge}</Badge>
        </div>
      )}
      <CardHeader className="pb-3 pt-5">
        <div className="mb-1">
          <p className="font-bold text-base leading-tight">{name}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
        </div>
        <div className="mt-3">
          {billingPeriod === "annual" ? (
            <>
              <div className="flex items-end gap-2">
                <span className="text-3xl font-bold">${annualMonthly}</span>
                <span className="text-muted-foreground mb-0.5 text-sm">/month</span>
                <Badge variant="secondary" className="mb-0.5 text-primary bg-primary/10 text-xs">Save {savingsPct}%</Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-1">Billed annually as <strong>${annualPrice.toLocaleString()}/year</strong></p>
            </>
          ) : (
            <div className="flex items-end gap-2">
              <span className="text-3xl font-bold">${monthlyPrice}</span>
              <span className="text-muted-foreground mb-0.5 text-sm">/month</span>
            </div>
          )}
        </div>
        <div className="mt-2 rounded-lg bg-primary/5 border border-primary/10 px-3 py-1.5 text-xs text-primary font-medium">
          7-day free trial · No charge today
        </div>
      </CardHeader>
      <CardContent className="flex-1 pb-2">
        <ul className="space-y-1.5">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2 text-xs">
              <Check className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" /> {f}
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter className="pt-3">
        <Link href="/register" className="w-full">
          <Button className={cn("w-full gap-2 text-sm", !highlight && "variant-outline")} variant={highlight ? "default" : "outline"} data-testid={ctaTestId}>
            <ArrowRight className="h-3.5 w-3.5" /> Start free trial
          </Button>
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function Landing() {
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("annual");
  const [audience, setAudience] = useState<"business" | "consultant">("business");

  const BillingToggle = ({ testIdMonthly, testIdAnnual }: { testIdMonthly: string; testIdAnnual: string }) => (
    <div className="inline-flex items-center rounded-full border bg-muted p-1 gap-1">
      <button
        onClick={() => setBillingPeriod("monthly")}
        className={cn(
          "rounded-full px-4 py-1 text-sm font-medium transition-all",
          billingPeriod === "monthly"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        )}
        data-testid={testIdMonthly}
      >
        Monthly
      </button>
      <button
        onClick={() => setBillingPeriod("annual")}
        className={cn(
          "rounded-full px-4 py-1 text-sm font-medium transition-all flex items-center gap-2",
          billingPeriod === "annual"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        )}
        data-testid={testIdAnnual}
      >
        Annual
        <span className="rounded-full bg-primary/10 text-primary text-xs px-2 py-0.5 font-semibold">Save up to 17%</span>
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <nav className="border-b sticky top-0 z-50 bg-background/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 flex items-center justify-between h-16">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-4 w-4 text-primary-foreground" />
            </div>
            <div>
              <span className="font-bold text-sm tracking-tight">Headwaters</span>
              <span className="text-muted-foreground text-sm"> Carbon Accounting</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/data-checklist">
              <Button variant="ghost" size="sm" className="gap-1.5 hidden sm:flex" data-testid="nav-checklist">
                <ClipboardList className="h-3.5 w-3.5" /> Data checklist
              </Button>
            </Link>
            <Link href="/login">
              <Button variant="ghost" size="sm" data-testid="nav-login">Sign in</Button>
            </Link>
            <Link href="/register">
              <Button size="sm" data-testid="nav-register">Start free trial</Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-6 pt-24 pb-12 text-center">
        <Badge variant="outline" className="mb-6 text-xs px-3 py-1 rounded-full font-normal gap-1.5">
          <Leaf className="h-3 w-3 text-primary" /> Built on the GHG Protocol & ISO 14064
        </Badge>
        <h1 className="font-display text-4xl md:text-6xl font-semibold tracking-tight leading-[1.1] mb-6">
          Carbon accounting<br />
          without the spreadsheet headache
        </h1>
        <p className="text-lg text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed">
          Headwaters gives sustainability consultants and growing businesses a calm, friendly place to measure, verify, and actually act on their emissions — accurate, audit-ready, and made for real people.
        </p>

        <div className="flex items-center justify-center gap-4 flex-wrap mb-6">
          <Link href="/register">
            <Button size="lg" className="gap-2" data-testid="hero-get-started">
              Start your 7-day free trial <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/login">
            <Button size="lg" variant="outline" data-testid="hero-sign-in">
              Sign in
            </Button>
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          7 days free · No charge today · Cancel any time
        </p>
      </section>

      {/* Audience turnstile */}
      <section className="max-w-6xl mx-auto px-6 pb-20">
        {/* Tab switcher */}
        <div className="flex justify-center mb-8">
          <div className="inline-flex items-center rounded-full border bg-muted p-1 gap-1">
            <button
              onClick={() => setAudience("business")}
              className={cn(
                "rounded-full px-5 py-2 text-sm font-medium transition-all flex items-center gap-2",
                audience === "business"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="turnstile-tab-business"
            >
              <Building2 className="h-4 w-4" /> For My Business
            </button>
            <button
              onClick={() => setAudience("consultant")}
              className={cn(
                "rounded-full px-5 py-2 text-sm font-medium transition-all flex items-center gap-2",
                audience === "consultant"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="turnstile-tab-consultant"
            >
              <Briefcase className="h-4 w-4" /> For Consultants
            </button>
          </div>
        </div>

        {audience === "business" ? (
          <div className="grid md:grid-cols-2 gap-10 items-start">
            {/* Left: pitch + bullets + checklist */}
            <div>
              <Badge variant="secondary" className="text-xs mb-4 w-fit">For businesses tracking their own footprint</Badge>
              <h2 className="text-2xl font-bold tracking-tight mb-3">Own your footprint, meet your targets</h2>
              <p className="text-muted-foreground text-sm leading-relaxed mb-6">
                Sign up, enter your company name, and start logging emissions in minutes. Headwaters guides you through Scope 1, 2 and 3 data entry with over 2,900 verified emission factors — no sustainability degree required. Set science-based reduction targets and produce disclosure-ready reports when you need them.
              </p>
              <ul className="space-y-2.5 mb-6">
                {[
                  "Pre-configured company workspace on signup",
                  `Guided data entry with ${FACTOR_LIBRARY_LABEL}`,
                  "Reduction targets with SBTi-aligned scenarios",
                  "Anomaly detection & data quality scoring",
                  "Downloadable GHG reports for CSRD, GRI, TCFD",
                ].map((b) => (
                  <li key={b} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" /> {b}
                  </li>
                ))}
              </ul>
              <DataChecklistCallout />
            </div>

            {/* Right: pricing + billing toggle */}
            <div>
              <div className="flex justify-center mb-5">
                <BillingToggle testIdMonthly="turnstile-business-toggle-monthly" testIdAnnual="turnstile-business-toggle-annual" />
              </div>
              <TurnstilePricingCard
                name={PLAN_NAMES[PLAN_TIERS.CONFLUENCE]}
                description="For businesses tracking their own footprint"
                monthlyPrice={250}
                annualPrice={2500}
                savingsPct={17}
                features={STARTER_FEATURES}
                billingPeriod={billingPeriod}
                highlight
                testId="turnstile-card-confluence"
                ctaTestId="turnstile-confluence-cta"
              />
            </div>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-10 items-start">
            {/* Left: pitch + bullets + checklist */}
            <div>
              <Badge variant="secondary" className="text-xs mb-4 w-fit">For sustainability consultants</Badge>
              <h2 className="text-2xl font-bold tracking-tight mb-3">Manage every client from one platform</h2>
              <p className="text-muted-foreground text-sm leading-relaxed mb-6">
                Run a full consulting practice from one workspace. Manage a portfolio of clients, deliver GHG Protocol-compliant inventories, and produce audit-ready reports — all without the spreadsheet chaos. Choose the plan that fits your client load, and upgrade as you grow.
              </p>
              <ul className="space-y-2.5 mb-6">
                {[
                  "Multi-client portfolio dashboard with verification progress",
                  "Per-client GHG reports with methodology appendix",
                  "CSV import wizard with smart column mapping",
                  "Scope 1, 2 & 3 with market-based & location-based Scope 2",
                  "Full audit trail for ISO 14064-3 assurance",
                ].map((b) => (
                  <li key={b} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" /> {b}
                  </li>
                ))}
              </ul>
              <DataChecklistCallout />
            </div>

            {/* Right: two pricing cards + billing toggle */}
            <div>
              <div className="flex justify-center mb-5">
                <BillingToggle testIdMonthly="turnstile-consultant-toggle-monthly" testIdAnnual="turnstile-consultant-toggle-annual" />
              </div>
              <div className="space-y-4">
                <TurnstilePricingCard
                  name={PLAN_NAMES[PLAN_TIERS.TRIBUTARY]}
                  description="Up to 5 client accounts per year"
                  monthlyPrice={350}
                  annualPrice={4000}
                  savingsPct={5}
                  features={CONSULTANT_STD_FEATURES}
                  billingPeriod={billingPeriod}
                  testId="turnstile-card-tributary"
                  ctaTestId="turnstile-tributary-cta"
                />
                <TurnstilePricingCard
                  name={PLAN_NAMES[PLAN_TIERS.MAINSTREAM]}
                  description="Unlimited client accounts"
                  monthlyPrice={550}
                  annualPrice={6000}
                  savingsPct={9}
                  features={CONSULTANT_UNLIMITED_FEATURES}
                  billingPeriod={billingPeriod}
                  highlight
                  badge="Most Popular"
                  testId="turnstile-card-mainstream"
                  ctaTestId="turnstile-mainstream-cta"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Two audience cards */}
      <section className="max-w-6xl mx-auto px-6 pb-20">
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold tracking-tight">Built for two types of climate work</h2>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <div className="rounded-2xl border bg-card p-8 flex flex-col shadow-soft">
            <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mb-5">
              <Briefcase className="h-6 w-6 text-primary" />
            </div>
            <Badge variant="secondary" className="text-xs mb-3 w-fit">For sustainability consultants</Badge>
            <h2 className="text-xl font-bold mb-3">Manage every client from one platform</h2>
            <p className="text-sm text-muted-foreground leading-relaxed mb-5">
              Run a full consulting practice from one workspace. Manage a portfolio of clients, deliver GHG Protocol-compliant inventories, and produce audit-ready reports without the spreadsheet chaos.
            </p>
            <ul className="space-y-2 mb-6 flex-1">
              {[
                "Multi-client portfolio dashboard with verification progress",
                "Per-client GHG reports with methodology appendix",
                "CSV import wizard with smart column mapping",
                "Scope 1, 2 & 3 with market-based & location-based Scope 2",
                "Full audit trail for ISO 14064-3 assurance"
              ].map(b => (
                <li key={b} className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" /> {b}
                </li>
              ))}
            </ul>
            <Link href="/register">
              <Button variant="outline" className="w-full gap-2" data-testid="card-consultant-get-started">
                Get started as a consultant →
              </Button>
            </Link>
          </div>

          <div className="rounded-2xl border bg-card p-8 flex flex-col shadow-soft">
            <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mb-5">
              <Building2 className="h-6 w-6 text-primary" />
            </div>
            <Badge variant="secondary" className="text-xs mb-3 w-fit">For businesses</Badge>
            <h2 className="text-xl font-bold mb-3">Own your footprint, meet your targets</h2>
            <p className="text-sm text-muted-foreground leading-relaxed mb-5">
              Sign up, enter your company name, and start logging emissions in minutes. Set science-based reduction targets, model what-if scenarios, and produce disclosure-ready reports — without needing a sustainability degree.
            </p>
            <ul className="space-y-2 mb-6 flex-1">
              {[
                "Pre-configured company workspace on signup",
                `Guided Scope 1, 2 & 3 data entry with ${FACTOR_COUNT_LABEL} factors`,
                "Reduction targets with SBTi-aligned scenarios",
                "Anomaly detection & data quality scoring",
                "Downloadable GHG reports for CSRD, GRI, TCFD"
              ].map(b => (
                <li key={b} className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" /> {b}
                </li>
              ))}
            </ul>
            <Link href="/register">
              <Button className="w-full gap-2" data-testid="card-business-get-started">
                Get started as a business →
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="border-y bg-muted/30">
        <div className="max-w-6xl mx-auto px-6 py-12 grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {[
            { value: FACTOR_COUNT_LABEL, label: "Traceable emission factors" },
            { value: "16", label: "Authoritative sources" },
            { value: "15", label: "Countries covered" },
            { value: "ISO 14064", label: "Audit trail ready" },
          ].map((stat) => (
            <div key={stat.label}>
              <div className="text-3xl font-bold text-primary font-mono tabular-nums">{stat.value}</div>
              <div className="text-sm text-muted-foreground mt-1">{stat.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="max-w-6xl mx-auto px-6 py-20">
        <div className="text-center mb-14">
          <h2 className="text-3xl font-bold tracking-tight mb-3">The full GHG Protocol toolkit</h2>
          <p className="text-muted-foreground max-w-xl mx-auto">
            Every feature a consultant or corporate sustainability team needs — in one platform.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            { icon: Database, title: `${FACTOR_COUNT_LABEL} Emission Factors`, desc: `${FACTOR_SOURCES_SHORT}. Every factor names its publisher file and row, and the project location picks the right one automatically.` },
            { icon: Shield, title: "Full Audit Trail", desc: "Every data change logged with previous and new value snapshots. Export a legal-defense-ready CSV for regulators or auditors." },
            { icon: BarChart3, title: "Scope 1, 2 & 3 Engine", desc: "Market-based and location-based Scope 2 reporting. All 15 Scope 3 categories. Cascading factor selection with inline detail panel." },
            { icon: FileCheck, title: "CSV Import Wizard", desc: "Drag-and-drop upload with smart column auto-mapping, row-level validation, and batch insert with full audit logging." },
            { icon: TrendingDown, title: "Reduction Targets", desc: "Set absolute or intensity-based targets. Model what-if scenarios — renewable switch, fleet electrification, travel reduction — and track progress." },
            { icon: Globe, title: "GHG Protocol Reports", desc: "Download formatted GHG reports with Scope 1/2/3 breakdowns, dual location/market Scope 2, methodology notes, and verification status." },
            { icon: Leaf, title: "Data Quality & Validation", desc: "Z-score anomaly detection, duplicate flagging, scope gap analysis, evidence tracking, and verification readiness scoring." },
            { icon: Users, title: "Multi-client Portfolio", desc: "Dashboard-level client overview with verification progress, scope coverage gaps, and data quality indicators across all engagements." },
            { icon: Award, title: "Verification Workflow", desc: "Four-stage verification: Unverified → Internal Review → Third-Party Verified → ISO 14064-3 Assured. Tracked per entry and per project." },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border bg-card p-6 shadow-soft">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center mb-4">
                <f.icon className="h-5 w-5 text-primary" />
              </div>
              <h3 className="font-semibold text-base mb-2">{f.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Emission sources */}
      <section className="border-y bg-muted/20">
        <div className="max-w-6xl mx-auto px-6 py-10">
          <p className="text-xs text-center text-muted-foreground mb-6 uppercase tracking-widest font-semibold">Emission factor sources</p>
          <div className="flex flex-wrap gap-3 justify-center">
            {["Emission Factors Hub 2026", "EPA eGRID2024", "UK DESNZ 2026", "Environment and Climate Change Canada", "Ember", "US Supply Chain GHG Factors", "IPCC AR6 GWPs"].map((src) => (
              <Badge key={src} variant="outline" className="text-xs px-3 py-1 rounded-full">{src}</Badge>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section className="max-w-6xl mx-auto px-6 py-20" id="pricing">
        <div className="text-center mb-12">
          <Badge variant="outline" className="mb-4 text-xs px-3 py-1 rounded-full font-normal gap-1.5">
            <Star className="h-3 w-3 text-primary" /> Simple, transparent pricing
          </Badge>
          <h2 className="text-3xl font-bold tracking-tight mb-3">Start free, upgrade when ready</h2>
          <p className="text-muted-foreground max-w-xl mx-auto mb-8">
            Every plan includes a 7-day free trial. No charge today, cancel any time.
          </p>

          {/* Billing toggle */}
          <div className="inline-flex items-center rounded-full border bg-muted p-1 gap-1">
            <button
              onClick={() => setBillingPeriod("monthly")}
              className={cn(
                "rounded-full px-5 py-1.5 text-sm font-medium transition-all",
                billingPeriod === "monthly"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="landing-toggle-monthly"
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingPeriod("annual")}
              className={cn(
                "rounded-full px-5 py-1.5 text-sm font-medium transition-all flex items-center gap-2",
                billingPeriod === "annual"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              data-testid="landing-toggle-annual"
            >
              Annual
              <span className="rounded-full bg-primary/10 text-primary text-xs px-2 py-0.5 font-semibold">Save up to 17%</span>
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">

          {/* Confluence */}
          <Card className="flex flex-col shadow-soft" data-testid="card-plan-confluence">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                  <Building2 className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="font-bold text-lg leading-tight">{PLAN_NAMES[PLAN_TIERS.CONFLUENCE]}</p>
                  <p className="text-xs text-muted-foreground">For businesses tracking their own footprint</p>
                </div>
              </div>

              <div className="mt-4">
                {billingPeriod === "annual" ? (
                  <>
                    <div className="flex items-end gap-2">
                      <span className="text-4xl font-bold">$208</span>
                      <span className="text-muted-foreground mb-1">/month</span>
                      <Badge variant="secondary" className="mb-1 text-primary bg-primary/10 text-xs">Save 17%</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">Billed annually as <strong>$2,500/year</strong></p>
                  </>
                ) : (
                  <div className="flex items-end gap-2">
                    <span className="text-4xl font-bold">$250</span>
                    <span className="text-muted-foreground mb-1">/month</span>
                  </div>
                )}
              </div>

              <div className="mt-3 rounded-lg bg-primary/5 border border-primary/10 px-3 py-2 text-xs text-primary font-medium">
                7-day free trial · No charge today
              </div>
            </CardHeader>

            <CardContent className="flex-1">
              <ul className="space-y-2.5">
                {STARTER_FEATURES.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm">
                    <Check className="h-4 w-4 text-primary shrink-0" /> {f}
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="pt-4">
              <Link href="/register" className="w-full">
                <Button variant="outline" className="w-full gap-2" data-testid="landing-confluence-cta">
                  <ArrowRight className="h-4 w-4" /> Start free trial
                </Button>
              </Link>
            </CardFooter>
          </Card>

          {/* Tributary */}
          <Card className="flex flex-col shadow-soft" data-testid="card-plan-tributary">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                  <Briefcase className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="font-bold text-lg leading-tight">{PLAN_NAMES[PLAN_TIERS.TRIBUTARY]}</p>
                  <p className="text-xs text-muted-foreground">Up to 5 client accounts/year</p>
                </div>
              </div>

              <div className="mt-4">
                {billingPeriod === "annual" ? (
                  <>
                    <div className="flex items-end gap-2">
                      <span className="text-4xl font-bold">$333</span>
                      <span className="text-muted-foreground mb-1">/month</span>
                      <Badge variant="secondary" className="mb-1 text-primary bg-primary/10 text-xs">Save 5%</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">Billed annually as <strong>$4,000/year</strong></p>
                  </>
                ) : (
                  <div className="flex items-end gap-2">
                    <span className="text-4xl font-bold">$350</span>
                    <span className="text-muted-foreground mb-1">/month</span>
                  </div>
                )}
              </div>

              <div className="mt-3 rounded-lg bg-primary/5 border border-primary/10 px-3 py-2 text-xs text-primary font-medium">
                7-day free trial · No charge today
              </div>
            </CardHeader>

            <CardContent className="flex-1">
              <ul className="space-y-2.5">
                {CONSULTANT_STD_FEATURES.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm">
                    <Check className="h-4 w-4 text-primary shrink-0" /> {f}
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="pt-4">
              <Link href="/register" className="w-full">
                <Button variant="outline" className="w-full gap-2" data-testid="landing-tributary-cta">
                  <ArrowRight className="h-4 w-4" /> Start free trial
                </Button>
              </Link>
            </CardFooter>
          </Card>

          {/* Mainstream */}
          <Card className="flex flex-col shadow-soft border-primary relative" data-testid="card-plan-mainstream">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2">
              <Badge className="px-3 py-1 text-xs">Most Popular</Badge>
            </div>
            <CardHeader className="pb-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                  <Users2 className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="font-bold text-lg leading-tight">{PLAN_NAMES[PLAN_TIERS.MAINSTREAM]}</p>
                  <p className="text-xs text-muted-foreground">Unlimited client accounts</p>
                </div>
              </div>

              <div className="mt-4">
                {billingPeriod === "annual" ? (
                  <>
                    <div className="flex items-end gap-2">
                      <span className="text-4xl font-bold">$500</span>
                      <span className="text-muted-foreground mb-1">/month</span>
                      <Badge variant="secondary" className="mb-1 text-primary bg-primary/10 text-xs">Save 9%</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">Billed annually as <strong>$6,000/year</strong></p>
                  </>
                ) : (
                  <div className="flex items-end gap-2">
                    <span className="text-4xl font-bold">$550</span>
                    <span className="text-muted-foreground mb-1">/month</span>
                  </div>
                )}
              </div>

              <div className="mt-3 rounded-lg bg-primary/5 border border-primary/10 px-3 py-2 text-xs text-primary font-medium">
                7-day free trial · No charge today
              </div>
            </CardHeader>

            <CardContent className="flex-1">
              <ul className="space-y-2.5">
                {CONSULTANT_UNLIMITED_FEATURES.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm">
                    <Check className="h-4 w-4 text-primary shrink-0" /> {f}
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="pt-4">
              <Link href="/register" className="w-full">
                <Button className="w-full gap-2" data-testid="landing-pro-cta">
                  <ArrowRight className="h-4 w-4" /> Start free trial
                </Button>
              </Link>
            </CardFooter>
          </Card>
        </div>

        <div className="mt-10 text-center text-sm text-muted-foreground space-y-1">
          <p>All plans include a 7-day free trial. Your card won't be charged until day 8.</p>
          <p>
            <Link href="/pricing" className="text-primary hover:underline underline-offset-2">
              View full pricing details →
            </Link>
          </p>
        </div>
      </section>

      {/* Data checklist callout */}
      <section className="border-y bg-muted/20">
        <div className="max-w-6xl mx-auto px-6 py-14">
          <div className="rounded-2xl border bg-card shadow-soft overflow-hidden md:grid md:grid-cols-2 gap-0">
            {/* Left: text */}
            <div className="px-8 py-10 flex flex-col justify-center">
              <Badge variant="outline" className="mb-4 text-xs w-fit px-3 py-1 rounded-full gap-1.5">
                <ClipboardList className="h-3 w-3 text-primary" /> Free resource
              </Badge>
              <h2 className="text-2xl font-bold tracking-tight mb-3">
                Not sure what data you'll need?
              </h2>
              <p className="text-muted-foreground mb-6 text-sm leading-relaxed">
                Download our plain-English data collection checklist. It explains exactly what bills, records, and documents you'll need — for every scope, with where to find each one — so you show up to your first session ready to go.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Link href="/data-checklist">
                  <Button className="gap-2 w-full sm:w-auto" data-testid="landing-checklist-cta">
                    <ClipboardList className="h-4 w-4" />
                    View &amp; download checklist
                  </Button>
                </Link>
              </div>
              <p className="text-xs text-muted-foreground mt-3">No account needed · Printable PDF</p>
            </div>

            {/* Right: preview tiles */}
            <div className="bg-muted/30 border-t md:border-t-0 md:border-l px-8 py-10 flex flex-col justify-center gap-3">
              {[
                { scope: "Scope 1", color: "bg-orange-500", items: ["Gas bills (kWh or therms)", "Fuel card statements (litres)", "HVAC refrigerant service records (kg)"] },
                { scope: "Scope 2", color: "bg-blue-500", items: ["Electricity bills (kWh per month)", "Renewable energy certificate (if any)", "District heating invoices (kWh)"] },
                { scope: "Scope 3", color: "bg-emerald-600", items: ["Flight records (route + class)", "Waste contractor tonnage report", "Staff commuting survey results"] },
              ].map((s) => (
                <div key={s.scope} className="flex gap-3 items-start">
                  <div className={`h-6 w-6 rounded-md ${s.color} flex items-center justify-center shrink-0 mt-0.5`}>
                    <span className="text-[9px] font-bold text-white leading-none">{s.scope.replace("Scope ", "S")}</span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold mb-1">{s.scope}</p>
                    <ul className="space-y-0.5">
                      {s.items.map((item) => (
                        <li key={item} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <CheckCircle className="h-2.5 w-2.5 text-primary shrink-0" /> {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
              <p className="text-xs text-muted-foreground mt-1 pl-9 italic">…plus consultant client-onboarding data, priority guidance, and more</p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-primary/5 border-y">
        <div className="max-w-6xl mx-auto px-6 py-20 text-center">
          <h2 className="text-3xl font-bold tracking-tight mb-4">Ready to ditch the spreadsheets?</h2>
          <p className="text-muted-foreground mb-8 max-w-lg mx-auto">
            Start your 7-day free trial today. Full access, no charge until your trial ends, cancel any time.
          </p>
          <div className="flex items-center justify-center gap-4 flex-wrap">
            <Link href="/register">
              <Button size="lg" className="gap-2" data-testid="cta-get-started">
                <Leaf className="h-4 w-4" />
                Start free trial
              </Button>
            </Link>
            <Link href="/pricing">
              <Button size="lg" variant="outline" data-testid="cta-see-pricing">
                See pricing
              </Button>
            </Link>
          </div>
          <div className="flex items-center justify-center gap-6 mt-8 text-sm text-muted-foreground flex-wrap">
            {["7 days free", "GHG Protocol compliant", "ISO 14064 audit ready"].map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <CheckCircle className="h-3.5 w-3.5 text-primary" /> {t}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="max-w-6xl mx-auto px-6 py-8 flex items-center justify-between text-sm text-muted-foreground flex-wrap gap-4">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded bg-primary flex items-center justify-center">
            <Droplets className="h-3 w-3 text-primary-foreground" />
          </div>
          <span>Headwaters Carbon Accounting</span>
          <span className="text-muted-foreground/50">·</span>
          <span>By Eddy Out Sustainability Consulting</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/pricing" className="hover:text-foreground transition-colors">Pricing</Link>
          <Link href="/data-checklist" className="hover:text-foreground transition-colors" data-testid="link-checklist">Data Checklist</Link>
          <Link href="/terms" className="hover:text-foreground transition-colors" data-testid="link-terms">Terms of Service</Link>
          <Link href="/privacy" className="hover:text-foreground transition-colors" data-testid="link-privacy">Privacy Policy</Link>
        </div>
      </footer>
    </div>
  );
}
