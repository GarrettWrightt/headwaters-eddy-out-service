import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Link } from "wouter";
import { openAssistant } from "@/components/assistant-widget";
import {
  Search,
  MessageCircle,
  GraduationCap,
  Compass,
  HelpCircle,
  LifeBuoy,
  BookOpen,
  ArrowRight,
} from "lucide-react";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

interface FaqItem {
  q: string;
  a: string;
  category: string;
}

const FAQS: FaqItem[] = [
  {
    category: "Getting Started",
    q: "I'm brand new — where do I start?",
    a: "Open Guides. It lays out everything you can make here, from your first footprint to a disclosure, each with its own plain-English walkthrough. For a first inventory, pick 'Measure your carbon footprint' and it walks you through Scope 1, 2, and 3 one question at a time, no jargon needed.",
  },
  {
    category: "Getting Started",
    q: "What is a carbon footprint / GHG inventory?",
    a: "A greenhouse gas (GHG) inventory is a complete list of the emissions your organization is responsible for over a period of time, measured in kgCO2e (kilograms of carbon dioxide equivalent). Headwaters organizes these into Scope 1, 2, and 3 following the GHG Protocol.",
  },
  {
    category: "Scopes",
    q: "What's the difference between Scope 1, 2 and 3?",
    a: "Scope 1 = direct emissions from sources you own or control (on-site fuel, company vehicles, refrigerant leaks). Scope 2 = indirect emissions from the energy you purchase (electricity, steam, heating, cooling). Scope 3 = all other indirect emissions in your value chain (business travel, purchased goods, waste, employee commuting, etc.).",
  },
  {
    category: "Scopes",
    q: "What is CO2e?",
    a: "CO2e stands for 'carbon dioxide equivalent'. Different greenhouse gases trap different amounts of heat, so we convert them all to a common unit using Global Warming Potential (GWP) factors. This lets you add methane, nitrous oxide, and CO2 together into one comparable number.",
  },
  {
    category: "Scopes",
    q: "Market-based vs location-based Scope 2 — what's the difference?",
    a: "Location-based reflects the average emissions intensity of the grid where you consume electricity. Market-based reflects the specific energy you've purchased (e.g. renewable energy certificates or a green tariff). The GHG Protocol asks you to report both where possible — Headwaters supports dual reporting.",
  },
  {
    category: "Data Entry",
    q: "How do I add emission data?",
    a: "You have four options: (1) Guided Setup for a prompted, step-by-step flow; (2) manual entry on a project; (3) CSV import with smart column auto-mapping; and (4) automatic PDF import that reads utility bills and invoices for you.",
  },
  {
    category: "Data Entry",
    q: "Can I import a utility bill or invoice?",
    a: "Yes. On the Import Data page, upload a PDF and Headwaters will automatically extract the relevant activity data (kWh, therms, gallons, etc.) and suggest entries for you to review before saving.",
  },
  {
    category: "Emission Factors",
    q: "What is an emission factor?",
    a: `An emission factor converts an activity (like 1 kWh of electricity or 1 litre of diesel) into kgCO2e. Headwaters ships with ${FACTOR_LIBRARY_LABEL} from ${FACTOR_SOURCES_SHORT}. Set a project's country, state or province and Headwaters picks the matching factor for that location. You can browse them all on the Emission Factors page.`,
  },
  {
    category: "Emission Factors",
    q: "Can I add my own custom emission factor?",
    a: "Yes. On the Emission Factors page click 'Add Custom Factor'. Your custom factors are private to your organization and appear alongside the built-in library when you create entries. This is useful for supplier-specific or region-specific factors not in the standard datasets.",
  },
  {
    category: "Reports & Audit",
    q: "How do I generate a report?",
    a: "Open a project and choose GHG Report for a formatted DOCX report, or Audit Document for a legal-defense-ready record. You can also export detailed CSVs in GHG Protocol audit format.",
  },
  {
    category: "Reports & Audit",
    q: "Where can I get all my raw data for an audit?",
    a: "Use the Raw Data Appendix page. It lets you preview every emission entry with full detail and download a complete, audit-ready export (plus the full audit trail) whenever you need it.",
  },
  {
    category: "Targets",
    q: "How do I set a reduction target?",
    a: "Go to Reduction Targets to set SBTi-aligned goals (e.g. reduce emissions 42% by 2030 from a baseline year). Your dashboard then tracks progress against each target automatically.",
  },
];

export default function Help() {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const s = search.toLowerCase().trim();
    if (!s) return FAQS;
    return FAQS.filter(
      (f) =>
        f.q.toLowerCase().includes(s) ||
        f.a.toLowerCase().includes(s) ||
        f.category.toLowerCase().includes(s),
    );
  }, [search]);

  const grouped = useMemo(() => {
    const map = new Map<string, FaqItem[]>();
    for (const f of filtered) {
      const list = map.get(f.category) || [];
      list.push(f);
      map.set(f.category, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1000px] mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="text-help-title">
          Help & FAQ
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Answers to common questions — and a built-in assistant whenever you need a hand.
        </p>
      </div>

      <Link href="/guides">
        <Card className="hover-elevate cursor-pointer bg-primary/5 border-primary/20" data-testid="card-help-guides-hero">
          <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold">Step-by-step guides</h3>
                <p className="text-sm text-muted-foreground">
                  Everything you can make here, each with its own plain-English walkthrough. The best place to start.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-primary shrink-0">
              Browse guides <ArrowRight className="h-4 w-4" />
            </span>
          </CardContent>
        </Card>
      </Link>

      <Card>
        <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-semibold">Ask Stream, your built-in assistant</h3>
              <p className="text-sm text-muted-foreground">
                Get instant answers about carbon accounting or how to use Headwaters.
              </p>
            </div>
          </div>
          <Button onClick={() => openAssistant()} data-testid="button-open-assistant-help">
            <MessageCircle className="h-4 w-4 mr-2" /> Start a chat
          </Button>
        </CardContent>
      </Card>

      <div className="grid sm:grid-cols-3 gap-3">
        <Link href="/guided">
          <Card className="hover-elevate cursor-pointer h-full" data-testid="card-help-guided">
            <CardContent className="p-4 space-y-2">
              <Compass className="h-5 w-5 text-primary" />
              <h3 className="font-medium text-sm">Guided Setup</h3>
              <p className="text-xs text-muted-foreground">
                Step-by-step prompts to capture your data.
              </p>
            </CardContent>
          </Card>
        </Link>
        <Link href="/training">
          <Card className="hover-elevate cursor-pointer h-full" data-testid="card-help-training">
            <CardContent className="p-4 space-y-2">
              <GraduationCap className="h-5 w-5 text-primary" />
              <h3 className="font-medium text-sm">Training Center</h3>
              <p className="text-xs text-muted-foreground">
                Short lessons on carbon accounting.
              </p>
            </CardContent>
          </Card>
        </Link>
        <Link href="/appendix">
          <Card className="hover-elevate cursor-pointer h-full" data-testid="card-help-appendix">
            <CardContent className="p-4 space-y-2">
              <LifeBuoy className="h-5 w-5 text-primary" />
              <h3 className="font-medium text-sm">Raw Data Appendix</h3>
              <p className="text-xs text-muted-foreground">
                Download audit-ready raw data anytime.
              </p>
            </CardContent>
          </Card>
        </Link>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search the FAQ…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          data-testid="input-search-faq"
        />
      </div>

      {grouped.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center space-y-3">
            <HelpCircle className="h-8 w-8 mx-auto text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No matching questions. Try the assistant instead.
            </p>
            <Button variant="outline" onClick={() => openAssistant(search)} data-testid="button-ask-assistant-empty">
              Ask the assistant
            </Button>
          </CardContent>
        </Card>
      ) : (
        grouped.map(([category, items]) => (
          <Card key={category}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                {category}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Accordion type="single" collapsible className="w-full">
                {items.map((item, i) => (
                  <AccordionItem key={i} value={`${category}-${i}`} data-testid={`faq-item-${category}-${i}`}>
                    <AccordionTrigger className="text-left text-sm">{item.q}</AccordionTrigger>
                    <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
                      {item.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
