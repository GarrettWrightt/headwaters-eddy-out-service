import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Droplets, ArrowLeft, CheckCircle2, FileText, Lightbulb, Zap, Building2, Globe } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { downloadChecklistPdf } from "@/lib/download";

interface ChecklistItem {
  what: string;
  why: string;
  where: string;
  unit: string;
}

interface Category {
  id: string;
  name: string;
  plain: string;
  items: ChecklistItem[];
  note?: string;
}

const SCOPE1: Category[] = [
  {
    id: "natural-gas",
    name: "Natural Gas",
    plain: "If your building has gas heating, hot water, or a gas hob, this applies to you.",
    items: [
      { what: "Monthly gas bills for the full year", why: "Shows exactly how much gas was burned", where: "Your gas supplier's online portal, or paper bills — ask your office/facilities manager", unit: "kWh, therms, or CCF on the bill" },
      { what: "Number of sites/meters (if more than one building)", why: "Each meter is a separate source", where: "Your gas supplier account or internal facilities list", unit: "Number of accounts" },
    ],
  },
  {
    id: "company-vehicles",
    name: "Company-Owned Vehicles (Cars, Vans, Trucks)",
    plain: "Any vehicle your organisation owns or leases — even a single delivery van counts.",
    items: [
      { what: "Fuel card statements or petrol/diesel receipts", why: "Fuel bought = direct emissions", where: "Fleet management system, fuel card provider (e.g. Allstar, Fleetcard), or expense claims", unit: "Litres or gallons" },
      { what: "Vehicle type for each vehicle", why: "Different engines emit at different rates", where: "V5 logbook, fleet register, or lease agreement", unit: "Make/model and fuel type (petrol, diesel, hybrid, electric)" },
      { what: "Mileage logs (if fuel receipts are not available)", why: "Mileage × vehicle type = estimated fuel use", where: "Fleet management software or driver mileage claim forms", unit: "Miles or km driven per vehicle per year" },
    ],
  },
  {
    id: "heating-oil",
    name: "Heating Oil / Fuel Oil / LPG",
    plain: "Applies if your building isn't on mains gas — common in rural locations.",
    items: [
      { what: "Fuel delivery invoices or receipts", why: "Each delivery = known volume burned", where: "Your oil or LPG supplier (e.g. Calor, Crown Oil)", unit: "Litres or gallons delivered" },
    ],
  },
  {
    id: "refrigerants",
    name: "Refrigerants (Air Conditioning & Commercial Refrigeration)",
    plain: "Applies if you have commercial air conditioning units, walk-in fridges, or industrial cooling. Even small offices with A/C units count.",
    items: [
      { what: "Annual HVAC / refrigeration maintenance report", why: "Engineers record how much refrigerant gas was topped up — this gas is a powerful greenhouse gas", where: "Your HVAC contractor or facilities manager — ask specifically for 'refrigerant gas logs' or 'F-gas records'", unit: "Kg of each gas type (e.g. R-410A, R-22, R-32)" },
    ],
    note: "Tip: In the UK, businesses using equipment with 5+ tonnes CO2e of F-gas must keep records by law — your contractor may already have this.",
  },
  {
    id: "generators",
    name: "Diesel Generators (if used)",
    plain: "Only if you have a backup generator that actually runs during the year.",
    items: [
      { what: "Fuel consumption records or purchase invoices", why: "Diesel burned = direct emissions", where: "Facilities manager or generator maintenance logs", unit: "Litres" },
    ],
  },
];

const SCOPE2: Category[] = [
  {
    id: "electricity",
    name: "Electricity",
    plain: "Every business with an electricity meter needs this — it's usually the single biggest Scope 2 source.",
    items: [
      { what: "Electricity bills for all 12 months of the reporting year", why: "Total kWh consumed is the core figure", where: "Your electricity supplier's online account, smart meter data, or paper bills", unit: "kWh (kilowatt-hours) per billing period" },
      { what: "Number of meters / sites (if more than one)", why: "Each site needs its own figures", where: "Your supplier account or facilities register", unit: "Number of accounts or MPAN numbers" },
    ],
  },
  {
    id: "renewable-certs",
    name: "Renewable Energy Certificate (optional — for green tariffs)",
    plain: "Only needed if you want to claim your electricity is '100% renewable'. Without a certificate, we use the grid average instead.",
    items: [
      { what: "REGO, REC, or Guarantees of Origin certificate from your energy supplier", why: "Proves your electricity came from a renewable source, allowing a zero Scope 2 market-based figure", where: "Your energy contract, supplier's annual certificate, or energy broker", unit: "Certificate document stating the volume (kWh) and source" },
    ],
    note: "If your supplier calls it a 'green tariff' but can't provide a certificate, it may not meet GHG Protocol requirements for market-based reporting.",
  },
  {
    id: "district-heat",
    name: "District Heating or Cooling (if applicable)",
    plain: "Applies to buildings connected to a shared energy network — more common in city-centre offices, universities, and new-build developments.",
    items: [
      { what: "District energy billing statements", why: "Shows how much heat or cooling was purchased", where: "Your district energy provider or building landlord", unit: "kWh or MWh consumed" },
    ],
  },
];

const SCOPE3: Category[] = [
  {
    id: "business-travel",
    name: "Business Travel (Flights, Rail, Hotels, Hire Cars)",
    plain: "One of the biggest Scope 3 sources for most service businesses. Even a few long-haul flights can dwarf your Scope 1 and 2.",
    items: [
      { what: "Flight booking records for all staff", why: "Each flight leg has an emissions factor based on route and class", where: "Your travel management company (e.g. Clarity, CTM), corporate travel booking tool, or expense reports", unit: "Origin airport → destination airport, cabin class (economy / business / first), and number of passengers" },
      { what: "Rail travel records", why: "Train emissions vary hugely by country and train type", where: "Expense reports, rail card accounts, or travel booking system", unit: "Journey (origin to destination) or total kilometres/miles" },
      { what: "Hotel nights", why: "Accommodation has an energy footprint per night", where: "Expense reports, travel booking system, or credit card statements", unit: "Number of nights × city/country" },
      { what: "Hire car / taxi / rideshare receipts", why: "Road transport outside company vehicles", where: "Expense claims, corporate account statements", unit: "Miles/km or total spend" },
    ],
    note: "Start here if you're a professional services firm — travel is almost always your #1 Scope 3 emission.",
  },
  {
    id: "commuting",
    name: "Employee Commuting",
    plain: "How your staff get to work. You don't need individual data — a short staff survey works perfectly.",
    items: [
      { what: "Total number of employees (headcount)", why: "Needed to scale up from survey results", where: "HR system or payroll", unit: "Number of full-time equivalents (FTEs)" },
      { what: "Commuting survey results", why: "Tells us how staff travel and how far", where: "Run a simple survey asking: primary transport mode, one-way distance, and days per week in the office", unit: "% of staff per mode (car, train, bus, cycle, walk), average distance (km/miles), average office days per week" },
    ],
    note: "A 5-question survey sent via email takes most teams under a week to complete. We'll help you design it.",
  },
  {
    id: "waste",
    name: "Waste Generated in Operations",
    plain: "What your business throws away — office waste, food waste, packaging, and any specialist waste.",
    items: [
      { what: "Waste contractor invoices or waste transfer notes", why: "Shows weight and type of waste disposed", where: "Your waste management company (e.g. Biffa, Veolia, Grundon) — request an annual tonnage summary", unit: "Tonnes or kg per waste stream (general waste, dry mixed recycling, food, WEEE, hazardous)" },
      { what: "Number of general waste collections (if invoice weights are unavailable)", why: "Allows estimation from bin size × collection frequency", where: "Facilities manager or waste contract details", unit: "Bin size (litres/m³) × collections per week" },
    ],
  },
  {
    id: "purchased-goods",
    name: "Purchased Goods & Services",
    plain: "Everything your business buys — from IT equipment to raw materials to marketing spend. The most important Scope 3 category for most businesses, but often the hardest to measure precisely.",
    items: [
      { what: "Annual accounts payable or procurement spend data by category", why: "Spend-based estimation is the standard starting point when supplier data isn't available", where: "Finance team / accounting software (e.g. Xero, QuickBooks, Sage) — export as categories (IT equipment, professional services, office supplies, etc.)", unit: "£/$/€ spend per category per year" },
      { what: "Supplier-specific emissions data for key suppliers (optional but more accurate)", why: "If a major supplier provides their product carbon footprint, it replaces the spend estimate", where: "Ask your top 5–10 suppliers by spend for their 'product carbon footprint' or 'Scope 3 Category 1 data'", unit: "kg CO₂e per unit or per £/$ spend" },
    ],
    note: "You don't need to be perfect here — a spend-based estimate is a valid starting point under the GHG Protocol and can be refined over time.",
  },
  {
    id: "upstream-transport",
    name: "Upstream Transportation & Distribution",
    plain: "The emissions from shipping goods or materials to your premises. Relevant if you regularly receive large deliveries — e.g. a manufacturer, retailer, or distributor.",
    items: [
      { what: "Freight and logistics invoices", why: "Weight × distance × transport mode = emissions", where: "Logistics provider (e.g. DHL, FedEx, own haulier)", unit: "Tonne-km by mode (road, rail, sea, air) OR total freight spend if tonne-km not available" },
    ],
  },
  {
    id: "leased-assets",
    name: "Upstream Leased Assets (if your landlord pays the bills)",
    plain: "If your organisation rents a building but the landlord controls the heating and electricity, those energy bills sit in Scope 3 rather than Scope 2.",
    items: [
      { what: "Landlord-supplied energy data or estimated floor area", why: "Need energy consumption for rented premises where you don't see the utility bills", where: "Ask your building landlord or managing agent for annual energy figures, or use floor area (m²) with an industry benchmark", unit: "kWh electricity and kWh gas per year, or floor area (m²)" },
    ],
  },
  {
    id: "downstream",
    name: "Use of Sold Products & End-of-Life (manufacturers & product companies only)",
    plain: "Only relevant if your organisation makes and sells physical products. Skip this section if you're a service business.",
    items: [
      { what: "Product sales volume and product specifications", why: "To calculate emissions when customers use or dispose of your product", where: "Sales records and product engineering / design data", unit: "Units sold per product SKU; energy consumed per use (watts); expected product lifespan (years)" },
      { what: "Customer or industry end-of-life data", why: "What happens to your product at end of life — landfill, recycling, incineration?", where: "Industry associations, product take-back schemes, or customer surveys", unit: "% by disposal route" },
    ],
  },
];

const CONSULTANT_EXTRAS: ChecklistItem[] = [
  { what: "Client company legal name and registered address", why: "Required for the GHG report cover page and legal accuracy", where: "Client's company registration documents or website", unit: "Text" },
  { what: "Reporting period (start date → end date)", why: "GHG inventories must cover a defined 12-month period", where: "Agree with your client — typically their financial year", unit: "e.g. 1 Jan 2024 – 31 Dec 2024" },
  { what: "Industry sector / business description", why: "Affects which emission categories are most relevant and which benchmarks apply", where: "Client website or Companies House / business registration", unit: "e.g. 'Professional services', 'Food manufacturing', 'Retail'" },
  { what: "Number of employees (full-time equivalents)", why: "Used for intensity metrics (emissions per employee) and commuting estimates", where: "Client HR team or annual report", unit: "FTE headcount" },
  { what: "Total revenue or turnover (optional)", why: "Used for revenue-based intensity metrics (tCO₂e / £ revenue)", where: "Client finance team or published accounts", unit: "£/$/€ per year" },
  { what: "Existing sustainability reports or prior GHG inventories", why: "Sets the baseline year and avoids duplicating work already done", where: "Client sustainability/ESG team", unit: "PDF or spreadsheet" },
  { what: "List of all operating sites / offices", why: "Each site may have its own utility meters and vehicles", where: "Client facilities or HR register", unit: "Address, floor area (m²), and lease type for each site" },
];

function ScopeSection({
  number,
  title,
  tagline,
  color,
  bgColor,
  borderColor,
  categories,
}: {
  number: string;
  title: string;
  tagline: string;
  color: string;
  bgColor: string;
  borderColor: string;
  categories: Category[];
}) {
  return (
    <div className={`rounded-2xl border-2 ${borderColor} overflow-hidden mb-10 print:break-inside-avoid`}>
      <div className={`${bgColor} px-6 py-4 flex items-start gap-3`}>
        <div className={`h-9 w-9 rounded-lg ${color} flex items-center justify-center shrink-0 mt-0.5`}>
          <span className="text-sm font-bold text-white">{number}</span>
        </div>
        <div>
          <h2 className="font-bold text-lg">{title}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{tagline}</p>
        </div>
      </div>

      <div className="divide-y">
        {categories.map((cat) => (
          <div key={cat.id} className="px-6 py-5">
            <h3 className="font-semibold text-sm mb-1">{cat.name}</h3>
            <p className="text-xs text-muted-foreground mb-3 italic">{cat.plain}</p>

            <div className="space-y-3">
              {cat.items.map((item, i) => (
                <div key={i} className="rounded-lg border bg-background p-3">
                  <div className="flex items-start gap-2 mb-2">
                    <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <p className="font-medium text-sm">{item.what}</p>
                  </div>
                  <div className="pl-6 grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Why it's needed</p>
                      <p className="text-xs text-muted-foreground">{item.why}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Where to find it</p>
                      <p className="text-xs text-muted-foreground">{item.where}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Format / unit</p>
                      <p className="text-xs text-muted-foreground">{item.unit}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {cat.note && (
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2">
                <Lightbulb className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-700 dark:text-amber-400">{cat.note}</p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function catToChecklistItem(cat: Category) {
  return {
    title: cat.name,
    why: cat.note ? `${cat.plain}  ${cat.note}` : cat.plain,
    what: cat.items.map((i) => `${i.what} (${i.unit})`),
    where: cat.items.map((i) => i.where),
  };
}

export default function DataChecklist() {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadChecklistPdf({
        title: "Data Collection Checklist",
        subtitle: "What data you need for your carbon footprint",
        intro: "A plain-English checklist of everything you'll need to build your first GHG inventory, organised by scope, with where to find each piece of information. Tick each item once you have it.",
        sections: [
          { heading: "Scope 1 — Direct emissions (fuel burned on-site or in owned vehicles)", items: SCOPE1.map(catToChecklistItem) },
          { heading: "Scope 2 — Purchased energy (electricity, heat, cooling)", items: SCOPE2.map(catToChecklistItem) },
          { heading: "Scope 3 — Value chain emissions", items: SCOPE3.map(catToChecklistItem) },
          { heading: "Project basics (useful before you start)", items: [{ title: "Organisation and reporting details", what: CONSULTANT_EXTRAS.map((i) => `${i.what} (${i.unit})`), where: CONSULTANT_EXTRAS.map((i) => i.where) }] },
        ],
      }, "data-collection-checklist.pdf");
    } catch (e) {
      toast({ title: "Couldn't download the checklist", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Print styles */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .print-break { page-break-before: always; }
          body { font-size: 11px; }
          @page { margin: 1.5cm; }
        }
      `}</style>

      {/* Nav */}
      <nav className="no-print border-b sticky top-0 z-50 bg-background/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-6 flex items-center justify-between h-16">
          <div className="flex items-center gap-3">
            <Link href="/">
              <button className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors text-sm">
                <ArrowLeft className="h-4 w-4" /> Back to home
              </button>
            </Link>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-primary flex items-center justify-center">
              <Droplets className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm">Headwaters</span>
          </div>
          <Button
            onClick={handleDownload}
            disabled={downloading}
            className="gap-2"
            data-testid="button-download-pdf"
          >
            <FileText className="h-4 w-4" />
            {downloading ? "Preparing…" : "Download PDF"}
          </Button>
        </div>
      </nav>

      {/* Print-only header */}
      <div className="hidden print:block mb-6">
        <div className="flex items-center gap-2 mb-2">
          <div className="h-8 w-8 rounded-lg bg-primary flex items-center justify-center">
            <Droplets className="h-4 w-4 text-white" />
          </div>
          <span className="font-bold text-lg">Headwaters Carbon Accounting</span>
        </div>
        <h1 className="text-2xl font-bold">Data Collection Checklist</h1>
        <p className="text-sm text-muted-foreground">headwaterscarbon.com · Generated for carbon accounting data collection</p>
        <hr className="mt-3" />
      </div>

      <div className="max-w-5xl mx-auto px-6 py-10">

        {/* Header */}
        <div className="text-center mb-12 no-print">
          <Badge variant="outline" className="mb-4 text-xs px-3 py-1 rounded-full gap-1.5">
            <FileText className="h-3 w-3 text-primary" /> Free download — no account needed
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight mb-4">
            What data do you need to collect?
          </h1>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto mb-6">
            A plain-English checklist covering everything you'll need to build your first carbon footprint — organised by scope, with exactly where to find each piece of information.
          </p>
          <Button onClick={handleDownload} disabled={downloading} size="lg" className="gap-2" data-testid="button-download-pdf-hero">
            <FileText className="h-5 w-5" /> {downloading ? "Preparing…" : "Download as PDF"}
          </Button>
          <p className="text-xs text-muted-foreground mt-3">Click Download PDF → Save as PDF in your browser's print dialog</p>
        </div>

        {/* How to use this guide */}
        <div className="rounded-xl border bg-primary/5 px-6 py-5 mb-10">
          <h2 className="font-bold mb-2 flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-primary" /> How to use this checklist
          </h2>
          <div className="grid md:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="font-semibold text-primary mb-1">Step 1 — Choose your scopes</p>
              <p className="text-muted-foreground">All businesses start with Scope 1 and Scope 2. Add the Scope 3 categories that apply to your business.</p>
            </div>
            <div>
              <p className="font-semibold text-primary mb-1">Step 2 — Gather your documents</p>
              <p className="text-muted-foreground">Work through each category. You'll usually need 12 months of bills, receipts, or records from the same reporting year.</p>
            </div>
            <div>
              <p className="font-semibold text-primary mb-1">Step 3 — Enter or upload to Headwaters</p>
              <p className="text-muted-foreground">Type figures manually, upload a spreadsheet, or scan a bill — Headwaters will do the calculations and produce your GHG report.</p>
            </div>
          </div>
        </div>

        {/* Tier cards */}
        <div className="grid md:grid-cols-3 gap-5 mb-12">
          <div className="rounded-xl border bg-card p-5 flex gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Building2 className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <p className="font-bold text-sm">Confluence — Single business</p>
                <Badge variant="secondary" className="text-xs">$250/mo</Badge>
              </div>
              <p className="text-xs text-muted-foreground">Use sections Scope 1, 2, and the Scope 3 categories that apply to your operations. You don't have to complete all of Scope 3 on day one.</p>
            </div>
          </div>
          <div className="rounded-xl border bg-card p-5 flex gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Zap className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <p className="font-bold text-sm">Tributary — up to 5 clients</p>
                <Badge variant="secondary" className="text-xs">$350/mo</Badge>
              </div>
              <p className="text-xs text-muted-foreground">Complete the full checklist once <em>per client</em>. Also collect the client onboarding details listed at the bottom of this document.</p>
            </div>
          </div>
          <div className="rounded-xl border border-primary bg-card p-5 flex gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Zap className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <p className="font-bold text-sm">Mainstream — no client cap</p>
                <Badge variant="secondary" className="text-xs">$550/mo</Badge>
              </div>
              <p className="text-xs text-muted-foreground">All Standard features plus unlimited clients. Ideal for growing practices managing a full portfolio.</p>
            </div>
          </div>
        </div>

        {/* ── SCOPE 1 ── */}
        <ScopeSection
          number="S1"
          title="Scope 1 — Direct Emissions"
          tagline="Emissions from sources your organisation owns or directly controls — fuel you burn, vehicles you own, refrigerant gases you use."
          color="bg-orange-500"
          bgColor="bg-orange-50 dark:bg-orange-950/30"
          borderColor="border-orange-200 dark:border-orange-800"
          categories={SCOPE1}
        />

        {/* ── SCOPE 2 ── */}
        <ScopeSection
          number="S2"
          title="Scope 2 — Purchased Energy"
          tagline="Emissions from energy you buy but don't generate yourself — mainly electricity, but also district heating or cooling."
          color="bg-blue-500"
          bgColor="bg-blue-50 dark:bg-blue-950/30"
          borderColor="border-blue-200 dark:border-blue-800"
          categories={SCOPE2}
        />

        {/* ── SCOPE 3 ── */}
        <div className="print-break">
          <ScopeSection
            number="S3"
            title="Scope 3 — Value Chain & Indirect Emissions"
            tagline="Everything else — from the goods you buy to the travel your staff take to the waste you throw away. Most businesses start with the first three categories below and expand over time."
            color="bg-emerald-600"
            bgColor="bg-emerald-50 dark:bg-emerald-950/30"
            borderColor="border-emerald-200 dark:border-emerald-800"
            categories={SCOPE3}
          />
        </div>

        {/* ── CONSULTANT EXTRAS ── */}
        <div className="rounded-2xl border-2 border-primary/30 overflow-hidden mb-10">
          <div className="bg-primary/5 px-6 py-4 flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-primary flex items-center justify-center shrink-0">
              <Zap className="h-4 w-4 text-white" />
            </div>
            <div>
              <h2 className="font-bold text-lg">Professional Plan — Additional Client Onboarding Data</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Collect these once per client, before you start building their carbon inventory.</p>
            </div>
          </div>
          <div className="px-6 py-5">
            <div className="space-y-3">
              {CONSULTANT_EXTRAS.map((item, i) => (
                <div key={i} className="rounded-lg border bg-background p-3">
                  <div className="flex items-start gap-2 mb-2">
                    <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <p className="font-medium text-sm">{item.what}</p>
                  </div>
                  <div className="pl-6 grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Why it's needed</p>
                      <p className="text-xs text-muted-foreground">{item.why}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Where to find it</p>
                      <p className="text-xs text-muted-foreground">{item.where}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Format / unit</p>
                      <p className="text-xs text-muted-foreground">{item.unit}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Scope 3 priority callout */}
        <div className="rounded-xl border bg-muted/30 px-6 py-5 mb-12">
          <h3 className="font-bold mb-3 flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" /> Which Scope 3 categories should I tackle first?
          </h3>
          <div className="grid md:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            {[
              { label: "Business travel", tip: "Almost always the #1 category for service firms. Start here." },
              { label: "Employee commuting", tip: "Quick to estimate with a short staff survey." },
              { label: "Waste", tip: "Your waste contractor can give you tonnage data in one email." },
              { label: "Purchased goods & services", tip: "Use spend data from your accounts system as a starting point." },
              { label: "Upstream transport", tip: "Relevant if you regularly receive freight deliveries." },
              { label: "Downstream categories (9–15)", tip: "Only relevant for product manufacturers. Skip if you're a service business." },
            ].map((row) => (
              <div key={row.label} className="flex gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <span className="font-semibold">{row.label} — </span>
                  <span className="text-muted-foreground">{row.tip}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* CTA */}
        <div className="no-print rounded-2xl border bg-primary/5 px-8 py-8 text-center mb-8">
          <h2 className="font-bold text-xl mb-2">Ready to start measuring?</h2>
          <p className="text-muted-foreground mb-6 max-w-lg mx-auto text-sm">
            Once you've gathered your data, Headwaters will guide you through entering it, calculate your carbon footprint, and produce a GHG Protocol-compliant report — no spreadsheets required.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Link href="/register">
              <Button className="gap-2" data-testid="checklist-cta-register">
                Start your free 7-day trial
              </Button>
            </Link>
            <Link href="/guided">
              <Button variant="outline" className="gap-2" data-testid="checklist-cta-guided">
                Try the guided setup wizard
              </Button>
            </Link>
          </div>
          <p className="text-xs text-muted-foreground mt-4">No charge today · Cancel any time</p>
        </div>

        {/* Footer */}
        <footer className="no-print text-center text-xs text-muted-foreground pb-6">
          <p>Headwaters Carbon Accounting · Built on the GHG Protocol & ISO 14064</p>
          <div className="flex items-center justify-center gap-4 mt-2">
            <Link href="/" className="hover:text-foreground transition-colors">Home</Link>
            <Link href="/pricing" className="hover:text-foreground transition-colors">Pricing</Link>
            <Link href="/help" className="hover:text-foreground transition-colors">Help</Link>
          </div>
        </footer>

        {/* Print footer */}
        <div className="hidden print:block text-center text-xs text-muted-foreground mt-8 pt-4 border-t">
          <p>Headwaters Carbon Accounting · headwaterscarbon.com · Built on the GHG Protocol & ISO 14064-1</p>
          <p className="mt-1">This checklist is for guidance only. Refer to the GHG Protocol Corporate Standard for full methodology requirements.</p>
        </div>
      </div>
    </div>
  );
}
