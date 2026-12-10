import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Link } from "wouter";
import { openAssistant } from "@/components/assistant-widget";
import {
  GraduationCap,
  BookOpen,
  Flame,
  Zap,
  Link2,
  Database,
  FileText,
  CheckCircle2,
  Circle,
  MessageCircle,
  Compass,
  Lightbulb,
} from "lucide-react";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

interface Lesson {
  heading: string;
  body: string;
}

interface Module {
  id: string;
  title: string;
  description: string;
  duration: string;
  icon: typeof Flame;
  lessons: Lesson[];
  cta?: { label: string; href: string };
}

const MODULES: Module[] = [
  {
    id: "basics",
    title: "Carbon Accounting 101",
    description: "The foundations: what GHG accounting is and why it matters.",
    duration: "5 min",
    icon: BookOpen,
    lessons: [
      {
        heading: "What is a GHG inventory?",
        body: "A greenhouse gas (GHG) inventory measures all the emissions your organization is responsible for over a period, expressed in kgCO2e (carbon dioxide equivalent). It's the foundation of any climate strategy — you can't reduce what you don't measure.",
      },
      {
        heading: "The GHG Protocol",
        body: "The GHG Protocol is the world's most widely used carbon accounting standard. It splits emissions into three 'scopes' so organizations report consistently and avoid double counting. Headwaters follows this standard throughout.",
      },
      {
        heading: "What is CO2e?",
        body: "Different gases warm the planet by different amounts. CO2e (carbon dioxide equivalent) converts them all to a single comparable unit using Global Warming Potential (GWP) factors, so methane, nitrous oxide, and CO2 can be added together.",
      },
    ],
  },
  {
    id: "scope1",
    title: "Scope 1 — Direct Emissions",
    description: "Emissions from sources you own or control.",
    duration: "4 min",
    icon: Flame,
    lessons: [
      {
        heading: "What counts as Scope 1?",
        body: "Scope 1 covers direct emissions: fuel burned on-site (natural gas boilers, furnaces), company-owned vehicles, and fugitive emissions like refrigerant or air-conditioning gas leaks.",
      },
      {
        heading: "Common Scope 1 activities",
        body: "Stationary combustion (natural gas, heating oil, propane), mobile combustion (fleet diesel/petrol, mileage), fugitive emissions (refrigerants, F-gases), and process emissions from industrial reactions.",
      },
      {
        heading: "Where to find the data",
        body: "Look at gas bills, fuel purchase records, fleet fuel cards, and maintenance logs for refrigerant top-ups. Enter the quantity consumed (e.g. therms of gas, litres of diesel) and Headwaters applies the right emission factor.",
      },
    ],
    cta: { label: "Add Scope 1 data", href: "/guided" },
  },
  {
    id: "scope2",
    title: "Scope 2 — Purchased Energy",
    description: "Indirect emissions from the energy you buy.",
    duration: "4 min",
    icon: Zap,
    lessons: [
      {
        heading: "What counts as Scope 2?",
        body: "Scope 2 covers indirect emissions from purchased electricity, steam, heating, and cooling. The emissions happen at the power plant, but you're responsible because you consumed the energy.",
      },
      {
        heading: "Location-based vs market-based",
        body: "Location-based uses the average emissions intensity of your local grid. Market-based reflects the specific energy you bought (e.g. a renewable tariff or RECs). The GHG Protocol asks for both — Headwaters supports dual reporting.",
      },
      {
        heading: "Where to find the data",
        body: "Your electricity bills show kWh consumed. Enter that figure and select your region so the correct grid factor is applied. If you buy renewable energy, record the market-based factor too.",
      },
    ],
    cta: { label: "Add Scope 2 data", href: "/guided" },
  },
  {
    id: "scope3",
    title: "Scope 3 — Value Chain",
    description: "All other indirect emissions, upstream and downstream.",
    duration: "6 min",
    icon: Link2,
    lessons: [
      {
        heading: "What counts as Scope 3?",
        body: "Scope 3 is everything else: business travel, employee commuting, purchased goods and services, waste, upstream and downstream transport, and use of sold products. It's often the largest share of a company's footprint.",
      },
      {
        heading: "The 15 categories",
        body: "The GHG Protocol defines 15 Scope 3 categories. You don't need them all — focus on the ones material to your business. For an office, that's usually purchased goods, business travel, commuting, and waste.",
      },
      {
        heading: "Estimation is okay",
        body: "Scope 3 often relies on estimates and spend-based factors (kgCO2e per dollar spent). Start with what you can measure, mark the data quality honestly, and refine over time. Headwaters tracks data quality on every entry.",
      },
    ],
    cta: { label: "Add Scope 3 data", href: "/guided" },
  },
  {
    id: "app",
    title: "Using Headwaters",
    description: "Get the most out of the platform's tools.",
    duration: "5 min",
    icon: Database,
    lessons: [
      {
        heading: "Four ways to add data",
        body: "Guided Setup (prompted, beginner-friendly), manual entry, CSV import with auto-mapping, and automatic PDF import that reads utility bills and invoices for you.",
      },
      {
        heading: "Emission factors & custom factors",
        body: `Browse the library of ${FACTOR_COUNT_LABEL} published factors on the Emission Factors page; each one names its source file and row. Need a supplier-specific number? Click 'Add Custom Factor' to create one that's private to your organization.`,
      },
      {
        heading: "Validation & data quality",
        body: "The Data check page flags anomalies, duplicates, and scope gaps in plain language, and every entry keeps a link to its source. Together with one inventory sign-off, this keeps your inventory audit-ready.",
      },
    ],
    cta: { label: "Browse emission factors", href: "/emission-factors" },
  },
  {
    id: "reporting",
    title: "Reporting & Audit Readiness",
    description: "Turn your data into credible, defensible reports.",
    duration: "4 min",
    icon: FileText,
    lessons: [
      {
        heading: "Generating reports",
        body: "Each project can produce a formatted GHG Report (DOCX) and an audit document. You can brand reports with your firm's logo and preparer name on the Organization settings page.",
      },
      {
        heading: "Setting reduction targets",
        body: "On the Reduction Targets page, set SBTi-aligned goals (e.g. 42% reduction by 2030). Your dashboard then tracks progress against baseline automatically.",
      },
      {
        heading: "The raw data appendix",
        body: "For audits, the Raw Data Appendix lets you preview and download every entry with full detail plus the complete audit trail — exactly what a verifier needs.",
      },
    ],
    cta: { label: "Set a reduction target", href: "/reduction-targets" },
  },
];

const STORAGE_KEY = "headwaters.training.completed";

export default function Training() {
  const [completed, setCompleted] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setCompleted(new Set(JSON.parse(raw)));
    } catch {
      // ignore
    }
  }, []);

  const toggle = (id: string) => {
    setCompleted((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const pct = Math.round((completed.size / MODULES.length) * 100);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1000px] mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="text-training-title">
          Training Center
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Short, plain-language lessons to take you from carbon-curious to confident.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-sm" data-testid="text-training-progress">
                {completed.size} of {MODULES.length} modules complete
              </p>
              <p className="text-xs text-muted-foreground">Mark a module done as you finish it.</p>
            </div>
          </div>
          <div className="w-full sm:w-56">
            <Progress value={pct} className="h-2" />
          </div>
        </CardContent>
      </Card>

      <div className="grid sm:grid-cols-2 gap-3">
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <Compass className="h-5 w-5 text-primary shrink-0" />
              <div>
                <h3 className="font-medium text-sm">Ready to practice?</h3>
                <p className="text-xs text-muted-foreground">Put it into action with Guided Setup.</p>
              </div>
            </div>
            <Link href="/guided">
              <Button size="sm" variant="outline" data-testid="button-training-guided">
                Open
              </Button>
            </Link>
          </CardContent>
        </Card>
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <MessageCircle className="h-5 w-5 text-primary shrink-0" />
              <div>
                <h3 className="font-medium text-sm">Need a hand?</h3>
                <p className="text-xs text-muted-foreground">Ask the assistant any question.</p>
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => openAssistant()} data-testid="button-training-assistant">
              Chat
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        {MODULES.map((m) => {
          const done = completed.has(m.id);
          return (
            <Card key={m.id} data-testid={`module-${m.id}`}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                      <m.icon className="h-5 w-5" />
                    </div>
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        {m.title}
                        <Badge variant="secondary" className="text-[10px]">
                          {m.duration}
                        </Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-0.5">{m.description}</p>
                    </div>
                  </div>
                  <Button
                    variant={done ? "secondary" : "ghost"}
                    size="sm"
                    className="shrink-0"
                    onClick={() => toggle(m.id)}
                    data-testid={`button-complete-${m.id}`}
                  >
                    {done ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 mr-1 text-primary" /> Done
                      </>
                    ) : (
                      <>
                        <Circle className="h-4 w-4 mr-1" /> Mark done
                      </>
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <Accordion type="single" collapsible className="w-full">
                  {m.lessons.map((l, i) => (
                    <AccordionItem key={i} value={`${m.id}-${i}`}>
                      <AccordionTrigger className="text-left text-sm">
                        <span className="flex items-center gap-2">
                          <Lightbulb className="h-3.5 w-3.5 text-muted-foreground" />
                          {l.heading}
                        </span>
                      </AccordionTrigger>
                      <AccordionContent className="text-sm text-muted-foreground leading-relaxed pl-6">
                        {l.body}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
                {m.cta && (
                  <div className="mt-2">
                    <Link href={m.cta.href}>
                      <Button variant="ghost" size="sm" className="px-0 text-primary" data-testid={`link-cta-${m.id}`}>
                        {m.cta.label} →
                      </Button>
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
